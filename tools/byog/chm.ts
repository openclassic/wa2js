import assert from "node:assert/strict";
import { decodeInterval } from "./lzx.ts";

function slice(data: Buffer, offset: number, size: number) {
  assert(offset >= 0 && size >= 0 && offset + size <= data.length, "Invalid CHM extent");
  return data.subarray(offset, offset + size);
}
function uint64(data: Buffer, offset: number) {
  return Number(data.readBigUInt64LE(offset));
}

// ITSF v3, ITSP directory. Skip index blocks and walk the PMGL leaves.
export function readChm(data: Buffer) {
  assert(data.toString("ascii", 0, 4) === "ITSF" && data.readUInt32LE(4) === 3, "Expected ITSF v3");
  const dir = slice(data, uint64(data, 72), uint64(data, 80));
  const raw = data.subarray(uint64(data, 88));
  assert(dir.toString("ascii", 0, 4) === "ITSP");
  const blockSize = dir.readUInt32LE(16);
  assert(blockSize >= 20);
  const entries = new Map<string, { section: number; offset: number; size: number }>();
  for (let p = dir.readUInt32LE(8); p < dir.length; p += blockSize) {
    const block = slice(dir, p, blockSize);
    if (block.toString("ascii", 0, 4) !== "PMGL") continue;
    const end = blockSize - block.readUInt32LE(4);
    let i = 20;
    function integer() {
      let value = 0,
        byte;
      do {
        assert(i < end);
        byte = block[i++];
        value = value * 128 + (byte & 127);
        assert(Number.isSafeInteger(value));
      } while (byte & 128);
      return value;
    }
    while (i < end) {
      const length = integer();
      const name = slice(block, i, length).toString();
      i += length;
      entries.set(name, { section: integer(), offset: integer(), size: integer() });
    }
  }
  function stream(suffix: string) {
    const name = Array.from(entries.keys()).find(
      (k) => k.startsWith("::DataSpace/Storage/MSCompressed/") && k.endsWith("/" + suffix),
    );
    const entry = name && entries.get(name);
    assert(entry && entry.section === 0, "Missing CHM stream " + suffix);
    return slice(raw, entry.offset, entry.size);
  }
  const control = stream("ControlData"),
    reset = stream("ResetTable"),
    content = stream("Content");
  assert(
    control.toString("ascii", 4, 8) === "LZXC" &&
      control.readUInt32LE(8) === 2 &&
      control.readUInt32LE(12) === 2 &&
      control.readUInt32LE(16) === 2 &&
      uint64(reset, 32) === 32768,
    "Unsupported CHM compression settings",
  );
  const size = uint64(reset, 16);
  assert(size <= 64 * 1024 * 1024 && size > 0, "Invalid manual size");
  const decoded = Buffer.alloc(size);
  const table = reset.readUInt32LE(12);
  for (let pos = 0; pos < size; pos += 65536) {
    const index = table + (pos / 32768) * 8;
    const start = uint64(reset, index);
    const end = pos + 65536 < size ? uint64(reset, index + 16) : content.length;
    decodeInterval(slice(content, start, end - start), decoded.subarray(pos, pos + 65536));
  }
  const files = new Map<string, Buffer>();
  for (const [name, { section, offset, size }] of entries) {
    if (!/^\/(?:[\w-]+\/)*[\w-]+\.(?:htm|css|jpg|jpeg|gif|png)$/i.test(name)) continue;
    assert(section === 0 || section === 1);
    files.set(name.slice(1), slice(section ? decoded : raw, offset, size));
  }
  return files;
}
