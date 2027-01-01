import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { readChm } from "./chm.ts";
import { write } from "./media.ts";
import { computeEncodeKey, sha256Buffer, transcodeFileArtifact } from "../pack/transcode.ts";

const pages = [
  "index",
  "first",
  "game",
  "spec",
  "setup",
  "thanks",
  ...Array.from({ length: 8 }, (_, i) => "scenario" + (i + 1)),
];

export function extractManual(source: string, master: string) {
  const candidates = fs
    .readdirSync(source, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.chm$/i.test(f.name))
    .map((f) => path.join(f.parentPath, f.name));
  const chm =
    candidates.find((file) => file === path.join(source, "补丁", "白色相簿2中文手册.chm")) ??
    candidates.find((file) => path.basename(file) === "白色相簿2中文手册.chm") ??
    candidates[0];
  if (!chm) return;
  const files = readChm(fs.readFileSync(chm));
  for (const page of pages) assert(files.has(page + ".htm"), "Missing manual page " + page);
  for (const [file, bytes] of files) write(path.join(master, "manual", file), bytes);
}

export async function optimizeManual(master: string, out: string, lossless: boolean) {
  const root = path.join(master, "manual");
  const dest = path.join(out, "manual");
  if (!fs.existsSync(root)) {
    for (const page of pages)
      write(
        path.join(dest, page + ".htm"),
        '<meta charset="utf-8"><h1>WHITE ALBUM 2</h1><p>未找到中文手册。点击或按空格继续阅读，按 Esc 打开菜单。存档保存在当前浏览器中。</p>',
      );
    return;
  }
  const files = fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.relative(root, path.join(f.parentPath, f.name)).split(path.sep).join("/"));
  const names = new Map<string, string>();
  for (const file of files) {
    if (/\.(htm|css)$/i.test(file)) continue;
    const source = path.join(root, file);
    let bytes = fs.readFileSync(source);
    let name = file;
    if (!lossless && /\.jpe?g$/i.test(file)) {
      const spec = { kind: "webp" as const, quality: 90, effort: 5 };
      const key = computeEncodeKey(sha256Buffer(bytes), spec);
      const result = await transcodeFileArtifact(source, spec, key, ".cache/transcode-cache");
      if (result.bytes.length < bytes.length) {
        bytes = Buffer.from(result.bytes);
        name = file.replace(/\.jpe?g$/i, ".webp");
      }
    }
    names.set(file.toLowerCase(), name);
    write(path.join(dest, name), bytes);
  }
  for (const file of files.filter((name) => /\.(htm|css)$/i.test(name))) {
    const bytes = fs.readFileSync(path.join(root, file));
    const charset = /(charset\s*=\s*["']?)(?:gbk|gb2312|gb18030)/i;
    const decoder = new TextDecoder(charset.test(bytes.toString("latin1")) ? "gb18030" : "utf8", {
      fatal: true,
    });
    // CHM lookups are case-insensitive (menu.htm asks for logo.gif, stored as Logo.gif).
    const html = decoder
      .decode(bytes)
      .replace(charset, "$1utf-8")
      .replace(/[\w./-]+\.(?:jpe?g|png|gif)\b/gi, (ref) => {
        const dir = path.posix.dirname(file);
        const target = names.get(path.posix.join(dir, ref).toLowerCase());
        assert(target, "Missing manual image " + ref);
        return path.posix.relative(dir, target);
      });
    // Opening the frameset directly should not request /favicon.ico outside the game mount.
    const icon = file === "index.htm" ? '<link rel="icon" href="../icon.svg">' : "";
    write(path.join(dest, file), icon + html);
  }
}
