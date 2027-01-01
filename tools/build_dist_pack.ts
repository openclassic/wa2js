import { assertCleanDist, resolvePackFile, packContentType } from "./pack/files.ts";
import { spawn } from "node:child_process";
import { hash } from "node:crypto";
import fs from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { Manifest } from "../src/engine/core/media.ts";
import { packIntoChunks, type PackInputItem } from "./pack/chunker.ts";
import type { AssetCategory, ChunkGroup } from "./pack/types.ts";
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACK_DIR = join(REPO_ROOT, "asset-pack");
const SW_PACK_SRC = join(REPO_ROOT, "tools/pack/sw-pack.js");

// Title atlases, window plates, title BGM and the opening cues of IC 1001/1002.
function isBootAsset(path: string): boolean {
  return (
    /^assets\/(?:sys|title|fonts)\//.test(path) ||
    /^assets\/bgs\/[^/]+\/(?:T\d{4}|sys_\d+|calender_\d+|weather|f0000|f0070|b106010|b102210|b990000|b100101|b100401)\.png$/i.test(
      path,
    ) ||
    path === "assets/sprites/ic/tak001111.png" ||
    /^assets\/audio\/(?:bgm\/(?:ic\/bgm000(?:04|05|12|13)|root\/bgm0005[23])|se\/ic\/se00(?:568|569|749)|voice\/ic\/v0000\d)\.ogg$/.test(
      path,
    )
  );
}

export function categorizeAsset(relPath: string): { category: AssetCategory; chunkGroup: ChunkGroup } {
  const chunkGroup = isBootAsset(relPath.replace(/\.(avif|webp)$/, ".png").replace(/\.(opus|wav)$/, ".ogg"))
    ? "boot"
    : "media";
  if (relPath.startsWith("assets/audio/voice/")) return { category: "voice", chunkGroup };
  if (relPath.startsWith("assets/audio/bgm/")) return { category: "bgm", chunkGroup };
  if (relPath.startsWith("assets/audio/se/")) return { category: "se", chunkGroup };
  if (relPath.startsWith("assets/bgs/")) return { category: "bgs", chunkGroup };
  if (relPath.startsWith("assets/sprites/")) return { category: "sprites", chunkGroup };
  if (relPath.startsWith("assets/fonts/")) return { category: "fonts", chunkGroup };
  if (relPath.startsWith("assets/movies/")) return { category: "movies", chunkGroup };
  if (relPath.startsWith("data/")) return { category: "data", chunkGroup: "volatile" };
  if (relPath.startsWith("manual/")) return { category: "manual", chunkGroup: "volatile" };
  return { category: "shell", chunkGroup: chunkGroup === "boot" ? "boot" : "volatile" };
}

function runVitePackBuild(outDir: string, externalSw: boolean): Promise<void> {
  return new Promise((resolveRun, rejectRun) => {
    const vpBin = join(REPO_ROOT, "node_modules/.bin/vp");
    const env: NodeJS.ProcessEnv = { ...process.env, WA2_PACK_BUILD: "1" };
    if (externalSw) env.WA2_EXTERNAL_SW = "1";
    else delete env.WA2_EXTERNAL_SW;
    const child = spawn(vpBin, ["build", "--outDir", outDir], {
      cwd: REPO_ROOT,
      stdio: "inherit",
      env,
    });
    child.on("error", rejectRun);
    child.on("exit", (code) => {
      if (code === 0) resolveRun();
      else rejectRun(new Error(`vp build exited with code ${code}`));
    });
  });
}

const digest = (bytes: Uint8Array) => hash("sha256", bytes);

async function main() {
  const { values } = parseArgs({
    options: { out: { type: "string" }, profile: { type: "string" }, "external-sw": { type: "boolean" } },
  });
  const read = (path: string) => fs.readFileSync(resolvePackFile(PACK_DIR, path));
  const { media } = JSON.parse(read("data/manifest.json").toString()) as Manifest;
  if (
    !media ||
    !["balanced", "compact", "high-quality", "lossless"].includes(media.profile) ||
    (values.profile && media.profile !== values.profile)
  )
    throw Error("Run assets:optimize for the requested profile first");
  const out = resolve(values.out ?? join(REPO_ROOT, "dist-pack", media.profile));
  // Build the shell and stream chunks independently. Vite clears its output on startup.
  fs.mkdirSync(dirname(out), { recursive: true });
  const temp = fs.mkdtempSync(out + "-chunks-");
  try {
    const [, { packed, movies }] = await Promise.all([
      runVitePackBuild(out, !!values["external-sw"]),
      chunkAssets(temp, media),
    ]);
    fs.renameSync(join(temp, "chunks"), join(out, "chunks"));
    for (const rel of movies) {
      fs.mkdirSync(dirname(join(out, rel)), { recursive: true });
      fs.copyFileSync(resolvePackFile(PACK_DIR, rel), join(out, rel));
    }
    const index = JSON.stringify(packed.index);
    fs.writeFileSync(join(out, "pack-index.json"), index);
    if (!values["external-sw"]) {
      const revision = digest(Buffer.from(index)).slice(0, 16);
      fs.writeFileSync(
        join(out, "sw-pack.js"),
        "// pack-index: " +
          revision +
          '\nself.PACK_INDEX_REVISION = "' +
          revision +
          '";\n' +
          fs.readFileSync(SW_PACK_SRC, "utf8"),
      );
    }
    const categories = packed.categoryStats;
    const { entries: gzipEntries, savedBytes: gzipSavedBytes } = packed.gzip;
    const totals = {
      gzipEntries,
      gzipSavedBytes,
      volatileRawBytes: categories.data.rawBytes + categories.manual.rawBytes,
      volatilePackedBytes: categories.data.packedBytes + categories.manual.packedBytes,
    };
    fs.writeFileSync(
      join(out, "build-report.json"),
      JSON.stringify({ profile: media.profile, totals, categories, chunks: packed.summaries }),
    );
    assertCleanDist(out);
    console.log(media.profile, packed.summaries.length, "chunks,", movies.length, "HLS files");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

async function chunkAssets(out: string, media: NonNullable<Manifest["media"]>) {
  const inventory = JSON.parse(fs.readFileSync(join(PACK_DIR, "inventory.json"), "utf8"));
  const inputs: PackInputItem[] = [];
  const movies: string[] = [];
  const voices: { file: string; item: PackInputItem }[] = [];

  for (const relPath of Object.keys(inventory).sort()) {
    const file = resolvePackFile(PACK_DIR, relPath);
    const dedupKey = inventory[relPath];
    const bytes = () => {
      const data = fs.readFileSync(file);
      if (digest(data) !== dedupKey) throw Error("Stale inventory: " + relPath);
      return data;
    };
    if (relPath.startsWith("assets/movies/")) {
      movies.push(relPath);
      continue;
    }
    const item: PackInputItem = {
      relPath,
      ...categorizeAsset(relPath),
      dedupKey,
      bytes,
      mime: packContentType(relPath)!,
    };
    inputs.push(item);
    if (item.category === "voice" && media.profile !== "lossless") voices.push({ file, item });
  }

  // Overlap small Opus reads with the shell build. Keep large lossless banks lazy.
  let cursor = 0;
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      while (cursor < voices.length) {
        const { file, item } = voices[cursor++];
        const data = await fs.promises.readFile(file);
        if (digest(data) !== item.dedupKey) throw Error("Stale inventory: " + item.relPath);
        item.bytes = data;
      }
    }),
  );
  fs.mkdirSync(join(out, "chunks"), { recursive: true });
  const packed = packIntoChunks(inputs, {
    profile: media.profile,
    chunkSizeBytes: Math.min(20, media.chunkSizeMiB) * 1024 * 1024 - 1,
    dedupByHash: true,
    emit(file, bytes) {
      fs.writeFileSync(join(out, file), bytes);
    },
  });
  return { packed, movies };
}
if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) await main();
