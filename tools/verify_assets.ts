import { verifyFidelity } from "./byog/fidelity.ts";
import fs from "node:fs";
import assert from "node:assert/strict";
import { inventory } from "./byog/inventory.ts";
import { movieUrl, type Manifest } from "../src/engine/core/media.ts";
import type { Scenario } from "../src/engine/core/flow.ts";
const root = "asset-pack";
const read = (rel: string) => fs.readFileSync(root + "/" + rel, "utf8");
verifyFidelity(root);
const hashes = inventory(root);
assert.deepEqual(hashes, JSON.parse(read("inventory.json")));
const m: Manifest = JSON.parse(read("data/manifest.json"));
const programs = new Map<string, Scenario>();
for (const id of m.scripts.root) programs.set(id, JSON.parse(read("data/scenario/" + id + ".json")));
for (const [id, p] of programs) {
  const text = read("data/scripts/root/" + id + ".txt").split(",");
  for (const prefix of Object.values(m.locales ?? {})) {
    const translated = read("data/" + prefix + "/" + id + ".txt").split(",");
    assert.equal(translated.length, text.length, id + " token alignment");
    for (const op of p.ops) {
      if (op.t === "line") assert(!!translated[op.token], id + " missing line");
      if (op.t === "choice")
        for (const option of op.options) assert(!!translated[option.token], id + " missing choice");
    }
  }
  assert(p.entry[0] != null && p.ops.length, id);
  for (const op of p.ops) {
    if (op.t === "movie") assert(hashes[movieUrl(m, op.id * 10) ?? ""], id + " movie " + op.id);
    if (op.t === "branch") assert(op.to >= 0 && op.to <= p.ops.length, id);
    if (op.t === "call" || op.t === "goto")
      assert(programs.get(op.scene)?.entry[op.label] != null, id + " -> " + op.scene);
    if ("token" in op) assert(text[op.token] != null, id);
    if (op.t === "choice") for (const item of op.options) assert(text[item.token], id);
  }
}
for (const file of new Set(Object.values(m.movies))) {
  assert(file && hashes[file] && file.endsWith("/index.m3u8"), String(file));
  const list = read(file);
  assert(list.includes('#EXT-X-MAP:URI="init.mp4"') && list.includes("#EXT-X-ENDLIST"), file);
  const segments = list.split(/\r?\n/).filter((line) => line && !line.startsWith("#"));
  assert(segments.length && segments.every((name) => /^seg_\d+\.m4s$/.test(name)), file);
  for (const name of ["init.mp4", ...segments])
    assert(hashes[file.replace("index.m3u8", name)], file + " " + name);
}
console.log(
  "Verified hashes",
  Object.keys(hashes).length,
  "scripts",
  programs.size,
  "movies",
  Object.keys(m.movies).length,
);
for (const audit of ["check_scenes", "test_images", "test_audio"]) await import("./" + audit + ".mjs");
