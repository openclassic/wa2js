import { test, expect } from "vite-plus/test";
import { directory, unpack, wav } from "../../tools/byog/archive.ts";
import { animation, image, png } from "../../tools/byog/images.ts";
import { lscr, decodeText, declarations, tokens } from "../../tools/byog/native.ts";
import { compile } from "../../tools/byog/compiler.ts";
import { inspectPng } from "../../tools/pack/mediaProbe.ts";
function words(...values: number[]) {
  const b = Buffer.alloc(values.length * 4);
  values.forEach((x, i) => b.writeInt32LE(x, i * 4));
  return b;
}
const parse = (b: Buffer) => directory((p, n) => b.subarray(p, p + n), b.length);
test("KCAP directory markers have no valid flags or offsets", () => {
  const b = Buffer.alloc(105);
  b.write("KCAP");
  b.writeUInt32LE(2, 12);
  b.writeInt32LE(-1, 16);
  b.write("a", 64);
  b.writeUInt32LE(104, 96);
  b.writeUInt32LE(1, 100);
  expect(parse(b)).toEqual([{ name: "a", flag: 0, index: 1, offset: 104, length: 1 }]);
  b[96]--;
  expect(() => parse(b)).toThrow();
});
test("LAC inverts only name bytes before NUL", () => {
  const b = Buffer.alloc(49);
  b.write("LAC");
  b[4] = 1;
  b[8] = 255 ^ 65;
  b[40] = 1;
  b[44] = 48;
  expect(parse(b)[0]).toMatchObject({ index: 0, name: "A", length: 1, offset: 48 });
  b[8] = 255 ^ 47;
  expect(() => parse(b)).toThrow();
});
test.each([3, 11])("LZSS prehistory is spaces, stored size %i", (len) => {
  const out = unpack(Buffer.concat([words(len, 3), Buffer.from([0, 0, 0])]));
  expect(out.toString()).toBe("   ");
  expect(out.equals(Buffer.alloc(3))).toBe(false);
});
test("LZSS overlap and bounded output", () => {
  const b = Buffer.concat([words(12, 4), Buffer.from([1, 65, 238, 240])]);
  expect(unpack(b).toString()).toBe("AAAA");
  for (const size of [3, 5, 0xffffffff]) {
    b.writeUInt32LE(size, 4);
    expect(() => unpack(b)).toThrow();
  }
});
test("RIFF skips unknown odd chunks and accepts extended fmt", () => {
  const b = Buffer.concat([
    Buffer.from("RIFF"),
    words(0),
    Buffer.from("WAVEJUNK"),
    words(1),
    Buffer.from([1, 0]),
    Buffer.from("fmt "),
    words(18, 65537, 44100, 88200, 1048578),
    Buffer.alloc(2),
    Buffer.from("data"),
    words(2),
    Buffer.alloc(2),
  ]);
  b.writeUInt32LE(b.length - 8, 4);
  expect(wav(b)).toEqual({ channels: 1, bits: 16, rate: 44100, offset: b.length - 2, length: 2 });
  b.writeUInt32LE(3, b.length - 6);
  expect(() => wav(b)).toThrow();
});
test.each([8, 24, 32])("TGA %i preserves source colors and origin", (depth) => {
  const h = Buffer.alloc(18);
  h[1] = Number(depth === 8);
  h[2] = depth === 8 ? 1 : 2;
  h[5] = 2;
  h[7] = 32;
  h[12] = 1;
  h[14] = 2;
  h[16] = depth;
  const b = Buffer.concat([
    h,
    Buffer.from(depth === 24 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 7, 4, 5, 6, 8, 0, 1]),
  ]);
  expect([...image(b).rgba]).toEqual([6, 5, 4, depth === 24 ? 255 : 8, 3, 2, 1, depth === 24 ? 255 : 7]);
  expect(inspectPng(png(image(b))).hasAlpha).toBe(depth !== 24);
  b[17] = 32;
  expect(image(b).rgba[0]).toBe(3);
  b[14] = 255;
  expect(() => image(b)).toThrow();
});
test("bottom-up BMP respects padded rows", () => {
  const b = Buffer.alloc(62);
  b.write("BM");
  b[10] = 54;
  b[14] = 40;
  b[18] = 1;
  b[22] = 2;
  b[26] = 1;
  b[28] = 24;
  b[54] = 1;
  b[58] = 2;
  expect([...image(b, true).rgba]).toEqual([0, 0, 2, 255, 0, 0, 1, 255]);
});
test("FNC declaration retains function number, types and wait bit", () => {
  const b = Buffer.alloc(126);
  b[0] = 194;
  b.write("Hold", 4);
  b[36] = 2;
  b[37] = 1;
  b[44] = 3;
  b[45] = 4;
  expect(declarations(b)[0]).toMatchObject({ id: 194, name: "Hold", types: [3, 4], wait: 1 });
});
test("LSCR native positions and WR before timer", () => {
  const b = Buffer.concat([
    Buffer.from("LSCR"),
    words(
      20,
      1,
      0,
      20,
      3,
      1,
      5,
      3,
      0,
      5,
      3,
      1,
      4,
      130,
      6,
      30,
      5,
      3,
      0,
      5,
      3,
      0,
      4,
      143,
      6,
      30,
      5,
      3,
      37000,
      4,
      196,
      6,
      30,
    ),
  ]);
  const program = lscr(b);
  expect(program.statements.map((s) => s.offset)).toEqual([20, 68, 108]);
  expect(compile("1000", program, ["", "line"], {})).toMatchObject({
    ops: [{ t: "line", token: 1 }],
    visuals: {
      1: [
        { ev: "windowClose", wait: false },
        { ev: "sync", ms: 37000 },
      ],
    },
  });
  b[16] = 19;
  expect(() => lscr(b)).toThrow();
});
test("Japanese CP932 and escaped breaks", () => {
  expect(decodeText(Buffer.from([0x82, 0xa0, 92, 110, 0x82, 0xa2]), "ja")).toBe("あ\nい");
});
test("Chinese cell rows include trail 7f and skip the level gap", () => {
  expect(decodeText(Buffer.from("889f89788bc59bd6", "hex"), "zh")).toBe("一你啊罅");
  for (const bad of ["9873", "9bd7", "88"]) expect(() => decodeText(Buffer.from(bad, "hex"), "zh")).toThrow();
});

test("LSCR switches reject negative counts and incomplete tables", () => {
  for (const count of [-2, -1]) {
    expect(() => tokens([0, 7, count])).toThrow("Invalid LSCR switch count");
  }
  expect(() => tokens([0, 7, 1, 0, 1])).toThrow("Truncated LSCR switch table");
  expect(tokens([0, 7, 1, 0, 1, 2])).toHaveLength(1);
});

test.each(["mask", "rgb"] as const)("PNG %s leaves source pixels intact", (mode) => {
  const rgba = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
  const source = { width: 2, height: 1, depth: 32, rgba };
  const expected = mode === "mask" ? [4, 4, 4, 255, 8, 8, 8, 255] : [1, 2, 3, 255, 5, 6, 7, 255];
  expect(png(source, mode)).toEqual(png({ ...source, rgba: Buffer.from(expected) }));
  expect([...rgba]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
});

test("INAS validates headers and frame table before decoding", () => {
  const b = Buffer.alloc(124);
  b.write("INAS");
  b.writeUInt32LE(1, 24);
  expect(() => animation(b.subarray(0, 24))).toThrow("Truncated INAS header");
  expect(() => animation(b.subarray(0, 115))).toThrow("Truncated INAS frame header");
  b.writeUInt32LE(1, 104);
  expect(() => animation(b)).toThrow("Invalid INAS frame count");
  b.writeUInt32LE(3, 104);
  expect(() => animation(b.subarray(0, 123))).toThrow("Truncated INAS frame table");
  b.writeUInt16LE(1, 116);
  b.writeUInt32LE(5, 120);
  expect(animation(b).ticks).toBe(5);
});
