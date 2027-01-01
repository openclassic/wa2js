import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { binaryOps } from "../../src/engine/core/lscr.ts";
import { vectors } from "./vectors.ts";
import { writeFileSync, openSync, closeSync, existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { build, env } from "./build_oracle.mjs";
import { evaluate, newRoute } from "../../src/engine/core/flow.ts";
import { readLscrWord, schedule } from "../../src/engine/core/native.ts";
import { directSoundDb, basicAudioDb, adjacentVolume } from "../../src/engine/core/sound.ts";

function pinned(path: string, sha: string) {
  const bytes = readFileSync(path);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha, "Unsupported input " + path);
  return bytes;
}
const root = [...(process.argv.includes("--wine")?[]:["asset-pack/oracle"]), "work/source", "work/source/WhiteAlbum2"].find((dir) => existsSync(dir + "/WA2.exe"));
const script = (scene: number) => "asset-pack/oracle/root/script/" + scene + ".bnr";
if (!root || ![1008, 2001, 3012].every((scene) => existsSync(script(scene)))) {
  console.log("SKIP oracle: supply a private WA2.exe under work/source and extract the script bank.");
  process.exit(0);
}
const exe = root + "/WA2.exe",
  chs = root + "/WA2_chs.exe";
pinned(exe, "c395d93f74695d2bb7a4fb2fe30486a5d37715b4c30bf20451883569bba3990b");
if (existsSync(chs)) pinned(chs, "2f39343e7db7fc7e872687b1cef86d213d2e6902b22b36ef5517b7f6a115415f");
const bnr = script(2001);
const bytes = pinned(bnr, "174591254c132945642d283b626bf68212b8075776d676e52e94ef544f5702f6");
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
build();
const batch = vectors({
    2001: bytes,
    1008: pinned(
      script(1008),
      "a5ce142944a32e10a13c5fa7886282730ded471d2f9b2446ab76dab2efb8d9c7",
    ),
    3012: pinned(
      script(3012),
      "9959798ea432294608e9e27a3c1910778b08d6e80aec434b38a7732413db2135",
    ),
  }),
  input = "work/oracle/vm.bin";
writeFileSync(input, batch.data);
const log = "work/oracle/vectors.txt",
  fd = openSync(log, "w");
try {
  execFileSync("work/oracle/wa2_unicorn", [exe, bnr, input], {
    env,
    stdio: ["ignore", fd, "inherit"],
  });
} finally {
  closeSync(fd);
}
const out = readFileSync(log, "utf8");
const totals = { d: 0, b: 0, r: 0, e: 0, f: 0, s: 0, a: 0 };
const route = newRoute();
for (const row of out.trim().split("\n")) {
  const [kind, ...fields] = row.split(" ");
  const [x, y, z, w, v, u, t] = fields.map(Number);
  if (kind === "v") {
    batch.verify(fields.map(Number));
    continue;
  }
  switch (kind) {
    case "d":
      assert.equal(z, directSoundDb(x, y), row);
      break;
    case "b":
      assert.equal(y, basicAudioDb(x), row);
      break;
    case "r":
      assert.equal(x, 4 * (totals.r + 1));
      assert.deepEqual({ value: y, pc: z }, readLscrWord(view, x));
      break;
    case "e":
      assert.equal(w, evaluate([binaryOps[x - 8], y, z], route), row);
      break;
    case "f":
      route.flags = y ? [x] : [];
      assert.equal(z, evaluate(["flag", x], route), row);
      break;
    case "s":
      assert.deepEqual(
        { update: !!w, present: !!v, deadline: u, debt: t },
        schedule(1000 + y, 1000, z, x),
        row,
      );
      break;
    case "a":
      assert.deepEqual({ saved: v, target: u === -1 ? undefined : u }, adjacentVolume(x, 98, y, z, w), row);
      break;
    default:
      throw Error(row);
  }
  totals[kind as keyof typeof totals]++;
}
assert.deepEqual(totals, { d: 2827, b: 257, r: 30575, e: 526, f: 512, s: 792, a: 72 });
const vm = batch.finish();
assert.deepEqual(vm, { programs: 3008, states: 14002 });
assert.equal(batch.counts.fault, 44);
console.log("LSCR (31 operators, 17 control slots)", vm, batch.counts, "0 diffs");
console.log("DirectSound, IBasicAudio, words, expressions, flags, scheduler, adjacent", totals, "0 diffs");

const comparisons = vm.states + Object.values(totals).reduce((sum, n) => sum + n, 0);
console.log(comparisons, "native state/vector comparisons, 0 diffs");

if (process.argv.includes("--wine")) {
  const { resolve } = await import("node:path");
  const { cpSync, copyFileSync, mkdirSync } = await import("node:fs");
  const game = resolve("work/oracle/game");
  const name = process.argv.includes("--chs") ? "WA2_chs.exe" : "WA2.exe";
  assert(existsSync(root + "/" + name));
  build(true);
  mkdirSync(game, { recursive: true });
  cpSync(root, game, { recursive: true, force: false, errorOnExist: false });
  copyFileSync(root + "/" + name, game + "/" + name);
  copyFileSync("work/oracle/d3d9.dll", game + "/d3d9.dll");
  execFileSync("wine32", [name], {
    cwd: game,
    stdio: "inherit",
    env: {
      ...process.env,
      WINEARCH: "win32",
      WINEPREFIX: resolve("work/wineprefix"),
      WINEDLLOVERRIDES: "mscoree,mshtml,winedbg=;d3d9=n,b",
    },
  });
}
