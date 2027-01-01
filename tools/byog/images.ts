import assert from "node:assert/strict";
import { deflateSync, crc32 } from "node:zlib";
// Normalize to top-down RGBA. BMP's fourth byte doubles as the wipe mask.
export function image(b: Buffer, bmp = false) {
  const u = (p: number) => b.readUInt16LE(p);
  const width = bmp ? b.readInt32LE(18) : u(12),
    h = bmp ? b.readInt32LE(22) : u(14),
    height = Math.abs(h);
  const depth = bmp ? u(28) : b[16],
    stride = depth / 8;
  const top = bmp ? h < 0 : !!(b[17] & 32);
  const pal = bmp ? 14 + b.readUInt32LE(14) : 18 + b[0];
  const step = bmp ? 4 : b[7] / 8;
  const first = bmp ? 0 : u(3);
  const start = bmp ? b.readUInt32LE(10) : pal + (b[1] ? u(5) * step : 0);
  const row = bmp ? Math.ceil((width * stride) / 4) * 4 : width * stride;
  assert(
    width > 0 &&
      height > 0 &&
      width * height <= 32000000 &&
      [8, 24, 32].includes(depth) &&
      start + height * row <= b.length,
    "Invalid dimensions",
  );
  if (bmp) assert(u(0) === 0x4d42 && b.readUInt32LE(30) === 0 && u(26) === 1);
  else assert(b[2] === (depth === 8 ? 1 : 2) && !(b[17] & 16));
  if (depth === 8) assert(step === 3 || step === 4);
  const rgba = Buffer.alloc(width * height * 4);
  let q = 0;
  for (let y = 0; y < height; y++) {
    let p = start + row * (top ? y : height - y - 1);
    for (let x = 0; x < width; x++, p += stride) {
      let s = p;
      if (depth === 8) {
        s = pal + (b[p] - first) * step;
        if (s < pal || s + step > start) throw Error("Palette index");
      }
      rgba[q++] = b[s + 2];
      rgba[q++] = b[s + 1];
      rgba[q++] = b[s];
      rgba[q++] = depth === 32 || (!bmp && depth === 8 && step === 4) ? b[s + 3] : 255;
    }
  }
  return { width, height, depth, rgba };
}
function chunk(name: string, payload: Buffer) {
  const b = Buffer.alloc(payload.length + 12);
  b.writeUInt32BE(payload.length);
  b.write(name, 4);
  payload.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4);
  return b;
}
export function png(
  { width, height, rgba, depth }: ReturnType<typeof image>,
  mode: "rgba" | "mask" | "rgb" = "rgba",
) {
  if (mode !== "rgba") rgba = Buffer.from(rgba);
  const h = Buffer.alloc(13);
  h.writeUInt32BE(width);
  h.writeUInt32BE(height, 4);
  h[8] = 8;
  h[9] = 6;
  const row = width * 4 + 1,
    b = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    const offset = y * row;
    b[offset] = 1;
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      if (mode === "mask") rgba[p] = rgba[p + 1] = rgba[p + 2] = rgba[p + (depth === 32 ? 3 : 2)];
      if (mode !== "rgba") rgba[p + 3] = 255;
      for (let c = 0; c < 4; c++)
        b[offset + 1 + x * 4 + c] = rgba[p + c] - (x ? rgba[p + c - 4] : 0);
    }
  }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", h),
    chunk("IDAT", deflateSync(b, { level: 1 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
export function animation(b: Buffer) {
  assert(b.length >= 36, "Truncated INAS header");
  assert.equal(b.toString("ascii", 0, 4), "INAS");
  const fps = b.readUInt32LE(20),
    count = b.readUInt32LE(24),
    start = 36 + 64 * count;
  assert(start + 16 <= b.length, "Truncated INAS frame header");
  const frameCount = b.readUInt32LE(start + 4);
  assert(frameCount >= 2, "Invalid INAS frame count");
  assert(start + 16 + (frameCount - 2) * 8 <= b.length, "Truncated INAS frame table");
  const frames: import("../../src/engine/core/overlays.ts").Animation["frames"] = [];
  let ticks = 0;
  for (let i = 0; i < frameCount - 2; i++) {
    const p = start + 16 + i * 8,
      f = b.readUInt16LE(p + 2),
      n = b.readUInt32LE(p + 4);
    assert(b.readUInt16LE(p) === 1 && f < count && n);
    const coord = (i: number) => b.readInt16LE(84 + 64 * f + 2 * i);
    frames.push([coord(0), coord(1), coord(2), coord(3), coord(4), coord(5), n]);
    ticks += n;
  }
  return { fps, frames, ticks };
}
