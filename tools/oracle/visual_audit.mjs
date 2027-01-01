import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { declarations, lscr, tokens, decodeText } from "../byog/native.ts";
import { numbers } from "../byog/effects.ts";
import { animation, image } from "../byog/images.ts";
import { maskName } from "../../src/engine/core/mask.ts";
import { grade } from "../../src/engine/render/grade.ts";

const read = fs.readFileSync;
const pack = "asset-pack/";
const hash = (b) => createHash("sha256").update(b).digest("hex");
const bump = (counts, name) => (counts[name] = (counts[name] ?? 0) + 1);

// The two function tables are registered at 4179b9 and dispatched at
// 453f8c. Slots 0..2 take the VM as this and bypass the ordinary table.
export function audit(exe, out) {
  const pe = read(exe);
  assert.equal(hash(pe), "c395d93f74695d2bb7a4fb2fe30486a5d37715b4c30bf20451883569bba3990b");
  const functions = [],
    scripts = [],
    assets = [];
  const strings = new TextDecoder("shift_jis").decode(pe.subarray(0xa0000, 0xd1800)).toLowerCase();
  for (const scope of ["root", "ic"]) {
    const base = "work/master/oracle/" + scope + "/",
      dir = pack + "oracle/" + scope + "/script/",
      files = fs.readdirSync(dir);
    const defs = files.filter((f) => /\.fnc$/i.test(f)).flatMap((f) => declarations(read(dir + f)));
    assert.equal(defs.length, scope === "root" ? 130 : 98);
    const byId = new Map(defs.map((fn) => [fn.id, { ...fn, calls: 0 }]));
    const references = {},
      literals = {};
    const ids = files.filter((f) => f.endsWith(".bnr"));
    assert.equal(ids.length, scope === "root" ? 187 : 31);
    for (const file of ids) {
      const id = file.slice(0, -4),
        raw = lscr(read(dir + file)),
        text = decodeText(read(dir + id + ".txt"), "ja").split(",");
      const calls = {},
        rules = {},
        projection = {};
      for (const { words: w } of raw.statements) {
        const ts = tokens(w);
        for (const { tag, arg, at } of ts) {
          if (tag === 3 && text[arg]) bump(literals, text[arg].toLowerCase());
          if (tag !== 4) continue;
          byId.get(arg).calls++;
          bump(calls, arg);
          if ([146, 147, 148, 225, 227].includes(arg)) {
            const [code, b, c, , shader] = numbers(w.slice(0, at));
            const mask = maskName(code);
            if (mask) {
              bump(rules, [code, shader].join("/"));
              bump(references, mask.replace("_mask", "") + ".bmp");
            }
            if (b > 0 && [146, 147, 225].includes(arg))
              bump(references, "b" + String(b).padStart(4, "0") + c);
          }
        }
      }
      if (scope === "root") {
        const s = JSON.parse(read(pack + "data/scenario/" + id + ".json"));
        for (const op of s.ops) bump(projection, op.rec?.ev ?? op.t);
        for (const rec of Object.values(s.visuals ?? {}).flat()) bump(projection, rec.ev);
        for (const call of Object.values(s.interludes ?? {}))
          bump(projection, call.script + "@" + call.label);
      }
      scripts.push({ scope, id, calls, rules, projection });
    }
    if (scope === "root")
      for (const fn of byId.values()) {
        const va =
          [0x452490, 0x453c10, 0x453ca0][fn.id] ??
          pe.readUInt32LE(fn.id < 128 ? 0xc0fc0 + 4 * fn.id : 0xc1010 + 4 * (fn.id - 128));
        // Decode from each entry so inline jump tables cannot misalign objdump.
        const asm = execFileSync(
          "objdump",
          ["-d", "-Mintel", "--start-address=" + va, "--stop-address=" + (va + 4096), exe],
          { encoding: "utf8" },
        );
        const lines = asm.split("\n").filter((line) => /^\s*[0-9a-f]+:/.test(line));
        const end = lines.findIndex((line) => line.includes("int3"));
        if (end >= 0) lines.length = end;
        assert(lines[0]?.includes(va.toString(16) + ":"), fn.name);
        functions.push({
          ...fn,
          handler: va.toString(16),
          directCalls: lines.flatMap((line) => line.match(/call\s+0x[0-9a-f]+/g) ?? []),
          listing: lines,
        });
      }
    for (const file of fs.readdirSync(base + "grp").filter((f) => /\.(bmp|amp|psh|ani)$/i.test(f))) {
      const name = file.toLowerCase(),
        stem = name.slice(0, -4),
        raw = read(base + "grp/" + file);
      const row = {
        scope,
        file,
        bytes: raw.length,
        hash: hash(raw),
        exeLiteral: strings.includes(name),
        scriptLiteral: literals[name] ?? 0,
        ruleUses: references[name] ?? 0,
      };
      if (name.endsWith(".amp")) {
        assert([256, 768, 1280].includes(raw.length));
        const ramp = Uint8ClampedArray.from({ length: 1024 }, (_, i) => (i % 4 === 3 ? 255 : i >> 2));
        grade(ramp, [...raw], 256);
        row.rgbRamp = Array.from({ length: 256 }, (_, i) => Array.from(ramp.subarray(i * 4, i * 4 + 3)));
        row.matchingPlatePrefix = references[stem.slice(0, -1)] ?? 0;
      } else if (name.endsWith(".ani")) Object.assign(row, animation(raw));
      else if (name.endsWith(".bmp")) {
        const { width, height, depth, rgba } = image(raw, true);
        const levels = Array(256).fill(0);
        for (let i = depth === 32 ? 3 : 2; i < rgba.length; i += 4) levels[rgba[i]]++;
        Object.assign(row, { width, height, depth, levels });
      } else
        row.instructions = raw
          .toString("latin1")
          .split(/\r?\n/)
          .map((s) => s.split("//")[0].trim())
          .filter(Boolean);
      assets.push(row);
    }
  }
  const report = { functions, scripts, assets };
  fs.writeFileSync(out + "/audit.json", JSON.stringify(report, null, 2));
  console.log(
    "Visual audit",
    functions.length,
    "handlers",
    scripts.length,
    "scripts",
    assets.length,
    "effect members",
  );
}
