import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hash } from "./media.ts";
import { resolvePackFile } from "../pack/files.ts";
export function inventory(root: string) {
  const hashes: Record<string, string> = {};
  for (const file of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    const rel = path.relative(root, path.join(file.parentPath, file.name)).split(path.sep).join("/");
    assert(!file.isSymbolicLink(), rel);
    if (rel.startsWith("oracle/") || file.isDirectory() || rel === "inventory.json") continue;
    const b = fs.readFileSync(resolvePackFile(root, rel));
    assert(b.length > 0, rel);
    if (rel.endsWith(".avif")) assert.equal(b.toString("ascii", 4, 12), "ftypavif", rel);
    else if (rel.endsWith(".webp")) assert.equal(b.toString("ascii", 8, 12), "WEBP", rel);
    else if (rel.endsWith(".opus")) assert(b.subarray(0, 64).includes("OpusHead"), rel);
    else if (rel.endsWith(".wav")) assert.equal(b.toString("ascii", 0, 4), "RIFF", rel);
    else if (rel.endsWith(".m3u8")) assert(b.toString().startsWith("#EXTM3U"), rel);
    else if (rel.endsWith(".m4s")) assert(b.subarray(0, 256).includes("moof"), rel);
    else if (rel.endsWith(".partbin")) assert(rel.includes(".wav."), rel);
    else if (rel.endsWith(".gif")) assert.equal(b.toString("ascii", 0, 3), "GIF", rel);
    else if (/\.jpe?g$/.test(rel)) assert.equal(b.readUInt16BE(), 0xffd8, rel);
    else if (rel.endsWith(".png")) assert.equal(b.toString("hex", 0, 8), "89504e470d0a1a0a", rel);
    else if (rel.endsWith(".ogg")) assert.equal(b.toString("latin1", 0, 4), "OggS", rel);
    else if (rel.endsWith(".mp4")) assert.equal(b.toString("latin1", 4, 8), "ftyp", rel);
    else if (rel.endsWith(".json")) JSON.parse(b.toString());
    else {
      assert(/\.(txt|htm|css)$/.test(rel) && !b.includes(0), rel);
      new TextDecoder("utf8", { fatal: true }).decode(b);
    }
    hashes[rel] = hash(b);
  }
  return hashes;
}
