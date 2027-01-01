import fs from "node:fs";
import assert from "node:assert/strict";
const limit = 128 * 1024 * 1024;
export function unpack(src: Buffer) {
  const size = src.readUInt32LE(4);
  assert(
    [src.length, src.length - 8].includes(src.readUInt32LE()) &&
      size <= limit &&
      size <= 9 * (src.length - 8),
    "Invalid LZSS size",
  );
  const dst = Buffer.alloc(size);
  let j = 0,
    i = 8;
  while (i < src.length) {
    const flags = src[i++];
    for (let bit = 1; bit <= 128 && i < src.length; bit *= 2) {
      if (flags & bit) dst[j++] = src[i++];
      else {
        const pair = src.readUInt16LE(i);
        i += 2;
        const slot = (pair & 255) | ((pair >> 4) & 3840);
        const distance = (j - 18 - slot) & 4095 || 4096;
        for (let n = ((pair >> 8) & 15) + 3; n-- > 0; j++) dst[j] = dst[j - distance] ?? 32;
      }
      assert(j <= size, "LZSS overflow");
    }
  }
  assert.equal(j, size);
  return dst;
}
type Read = (offset: number, size: number) => Buffer;
export function directory(read: Read, size: number) {
  const header = read(0, 8),
    k = header.toString("latin1", 0, 4) === "KCAP";
  assert(k || header.toString("latin1", 0, 4) === "LAC\0");
  const count = k ? read(12, 4).readUInt32LE() : header.readUInt32LE(4);
  const stride = k ? 44 : 40,
    start = k ? 16 : 8;
  assert(count <= 100000 && start + count * stride <= size);
  const rows = read(start, count * stride),
    entries = [],
    names = new Set();
  const decoder = new TextDecoder("shift_jis", { fatal: true });
  let end = start + rows.length;
  for (let index = 0; index < count; index++) {
    const r = rows.subarray(index * stride);
    const length = r.readUInt32LE(k ? 40 : 32);
    if (!length && k) continue;
    const offset = r.readUInt32LE(36),
      flag = k ? r.readUInt32LE() : 0;
    assert(
      length > 0 && length <= limit && offset === end && offset + length <= size && flag <= 1,
      "Invalid member range",
    );
    end += length;
    let bytes = r.subarray(k ? 4 : 0, k ? 28 : 32);
    if (bytes.includes(0)) bytes = bytes.subarray(0, bytes.indexOf(0));
    const name = decoder.decode(k ? bytes : bytes.map((c) => c ^ 255));
    assert(
      name && !/[\\/:]|^\.{1,2}$/.test(name) && !names.has(name.toLowerCase()),
      "Invalid member " + name,
    );
    names.add(name.toLowerCase());
    entries.push({ index, name, offset, length, flag });
  }
  assert.equal(end, size);
  return entries;
}
export function* archive(file: string) {
  const fd = fs.openSync(file, "r");
  try {
    const read: Read = (p, n) => {
      const b = Buffer.alloc(n);
      assert.equal(fs.readSync(fd, b, 0, n, p), n);
      return b;
    };
    for (const entry of directory(read, fs.fstatSync(fd).size)) {
      const raw = read(entry.offset, entry.length);
      yield { entry, data: entry.flag ? unpack(raw) : raw };
    }
  } finally {
    fs.closeSync(fd);
  }
}
export function wav(b: Buffer) {
  assert(b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WAVE");
  const declared = b.readUInt32LE(4);
  const end = declared === b.length ? declared : declared + 8;
  assert(end <= b.length);
  let format, data;
  for (let i = 12; i < end;) {
    const n = b.readUInt32LE(i + 4);
    assert(i + 8 + n <= end);
    switch (b.toString("latin1", i, i + 4)) {
      case "fmt ":
        assert(n >= 16 && b.readUInt16LE(i + 8) === 1);
        format = {
          channels: b.readUInt16LE(i + 10),
          rate: b.readUInt32LE(i + 12),
          bits: b.readUInt16LE(i + 22),
        };
        break;
      case "data":
        data = { offset: i + 8, length: n };
    }
    i += 8 + n + (n & 1);
  }
  assert(format && data && format.rate && [1, 2].includes(format.channels) && format.bits === 16);
  return { ...format, ...data };
}
