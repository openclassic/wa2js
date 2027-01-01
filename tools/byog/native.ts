import {readLscrWord} from "../../src/engine/core/native.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
const jp = new TextDecoder("shift_jis", { fatal: true });
const cells = fs
  .readFileSync(new URL("../chinese.txt", import.meta.url), "utf8")
  .replace(/[\r\n]/g, "");
assert.equal(cells.length, 3603);
export function decodeText(b: Buffer, lang: "ja" | "zh") {
  let s = "";
  if (lang === "ja") s = jp.decode(b);
  else
    for (let i = 0; i < b.length; i++) {
      const a = b[i];
      if (a < 128) {
        s += String.fromCharCode(a);
        continue;
      }
      const code = b.readUInt16BE(i++);
      if (code < 0x889f) {
        s += jp.decode(b.subarray(i - 1, i + 1));
        continue;
      }
      // Font rows include the 0x7f slot, but omit the gap between JIS levels.
      const index = (a - 136) * 189 + b[i] - 159 - (code >= 0x989f ? 44 : 0);
      assert(
        b[i] >= 64 && b[i] <= 252 && (code < 0x9873 || code >= 0x989f) && cells[index],
        "Unknown font cell " + code.toString(16),
      );
      s += cells[index];
    }
  return s.replaceAll("\u001e", "").replaceAll("\t", "").replaceAll("\\n", "\n");
}
export function declarations(b: Buffer) {
  const rows = [];
  for (let p = 4, id = b.readUInt32LE(); p < b.length; id++) {
    const n = b[p + 32];
    assert(n <= 16 && p + 120 + n <= b.length);
    rows.push({
      id,
      name: jp.decode(b.subarray(p, p + 32)).split("\0")[0],
      wait: b[p + 33],
      result: b.readUInt32LE(p + 36),
      types: [...b.subarray(p + 40, p + 40 + n)],
    });
    p += 120 + n;
  }
  return rows;
}
export function auxiliary(name: string, b: Buffer) {
  if (/fnc$/i.test(name)) return declarations(b);
  if (/vrb$/i.test(name))
    return jp
      .decode(b)
      .trim()
      .split(/\r?\n/)
      .map((r) => r.split(","));
  if (b.length === 4) return b.readUInt32LE();
  const n = b.readUInt32LE();
  assert.equal(b.length, 4 + n * 260);
  return Array.from({ length: n }, (_, i) => ({
    id: b.readUInt32LE(4 + i * 260),
    name: jp.decode(b.subarray(8 + i * 260, 264 + i * 260)).split("\0")[0],
  }));
}
export function lscr(b: Buffer) {
  assert.equal(b.toString("latin1", 0, 4), "LSCR");
  const n = b.readUInt32LE(8),
    start = b.readUInt32LE(4);
  assert(start === 12 + 8 * n && start <= b.length && b.length % 4 === 0);
  const labels: Record<number, number> = {};
  for (let i = 12; i < start; i += 8) {
    const pc = b.readUInt32LE(i + 4);
    assert(pc >= start && pc <= b.length && pc % 4 === 0);
    labels[b.readUInt32LE(i)] = pc;
  }
  const view=new DataView(b.buffer,b.byteOffset,b.length);
  const statements = [];
  let offset = start,
    words: number[] = [];
  for (let i = start; i < b.length; i += 4) {
    const x = readLscrWord(view,i).value|0;
    if (x === 30 && words.at(-1) === 6) {
      words.pop();
      statements.push({ offset, words });
      words = [];
      offset = i + 4;
    } else words.push(x);
  }
  return { labels, statements, tail: words };
}
export function tokens(w: number[]) {
  const out = [];
  for (let i = 0; i < w.length - 1;) {
    const at = i,
      tag = w[i++],
      arg = w[i++];
    let value = arg;
    if (tag === 5) {
      value = w[i++];
      if (arg === 4) {
        const b = Buffer.alloc(4);
        b.writeInt32LE(value);
        value = b.readFloatLE();
      }
    } else if (tag === 0) {
      // Inline control-flow destinations and switch tables are not postfix tokens.
      if (arg === 7) {
        assert(w[i] >= 0, "Invalid LSCR switch count");
        const end = i + 2 + 2 * w[i];
        assert(end <= w.length, "Truncated LSCR switch table");
        i = end;
      } else if (arg === 5) i += 4;
      else if (arg === 2) i += 2;
      else if ([3, 6, 12].includes(arg)) i++;
    }
    assert(i <= w.length && tag >= 0 && tag <= 6, "Invalid LSCR token");
    out.push({ tag, arg, at, value });
  }
  return out;
}
