import assert from "node:assert/strict";

// CHM LZX reads bits high first inside little-endian 16-bit words.
class Bits {
  data: Buffer;
  pos = 0;
  constructor(data: Buffer) {
    this.data = data;
  }
  read(count: number) {
    let value = 0;
    while (count) {
      const left = 16 - (this.pos % 16);
      const take = Math.min(count, left);
      const word = this.data.readUInt16LE(Math.floor(this.pos / 16) * 2);
      value = (value << take) | ((word >>> (left - take)) & ((1 << take) - 1));
      count -= take;
      this.pos += take;
    }
    return value;
  }
}

function tree(bits: Bits, lengths: number[]) {
  // Canonical codes, ordered by length and then by symbol.
  const codes = new Map<number, number>();
  let code = 1;
  for (let n = 1; n <= 16; n++) {
    code *= 2;
    lengths.forEach((length, symbol) => {
      if (length === n) codes.set(code++, symbol);
    });
    assert(code <= 2 ** (n + 1), "Oversubscribed LZX tree");
  }
  return () => {
    let key = 1;
    for (let i = 0; i < 16; i++) {
      key = key * 2 + bits.read(1);
      const symbol = codes.get(key);
      if (symbol !== undefined) return symbol;
    }
    throw Error("Invalid LZX code");
  };
}

// Each block describes changes to the preceding block's code lengths.
function update(bits: Bits, lengths: number[], start: number, end: number) {
  const symbol = tree(
    bits,
    Array.from({ length: 20 }, () => bits.read(4)),
  );
  for (let i = start; i < end;) {
    const s = symbol();
    let count = 1,
      value = 0;
    if (s === 17) count = 4 + bits.read(4);
    else if (s === 18) count = 20 + bits.read(5);
    else {
      if (s === 19) count = 4 + bits.read(1);
      value = (lengths[i] + 17 - (s === 19 ? symbol() : s)) % 17;
      assert(value >= 0);
    }
    assert(i + count <= end);
    lengths.fill(value, i, i + count);
    i += count;
  }
}

// Decode one independent reset interval of the manual (64 KiB window).
export function decodeInterval(input: Buffer, output: Buffer) {
  const bits = new Bits(input);
  assert(bits.read(1) === 0, "Unsupported LZX Intel transform");
  const main = Array<number>(256 + 32 * 8).fill(0);
  const lengths = Array<number>(249).fill(0);
  const recent = [1, 1, 1];
  let pos = 0;
  while (pos < output.length) {
    const type = bits.read(3);
    const size = bits.read(24);
    const end = pos + size;
    assert(size && type >= 1 && type <= 3, "Invalid LZX block");
    if (type === 3) {
      let offset = (Math.floor(bits.pos / 16) + 1) * 2;
      for (let i = 0; i < 3; i++, offset += 4) recent[i] = input.readUInt32LE(offset);
      const count = Math.min(size, output.length - pos);
      assert(input.copy(output, pos, offset, offset + count) === count);
      pos += count;
      bits.pos = (offset + size + (size % 2)) * 8;
      continue;
    }
    const aligned =
      type === 2
        ? tree(
            bits,
            Array.from({ length: 8 }, () => bits.read(3)),
          )
        : undefined;
    update(bits, main, 0, 256);
    update(bits, main, 256, main.length);
    const token = tree(bits, main);
    update(bits, lengths, 0, lengths.length);
    const length = tree(bits, lengths);
    while (pos < end && pos < output.length) {
      const t = token();
      if (t < 256) output[pos++] = t;
      else {
        const slot = (t - 256) >> 3;
        const count = 2 + (t & 7) + ((t & 7) === 7 ? length() : 0);
        let distance;
        if (slot < 3) {
          distance = recent[slot];
          recent[slot] = recent[0];
        } else {
          const extra = (slot >> 1) - 1;
          const base = ((2 + (slot % 2)) << extra) - 2;
          distance = base + (aligned && extra >= 3 ? bits.read(extra - 3) * 8 + aligned() : bits.read(extra));
          recent[2] = recent[1];
          recent[1] = recent[0];
        }
        recent[0] = distance;
        assert(distance > 0 && distance <= pos && pos + count <= end, "Invalid LZX match");
        for (let i = 0; i < count && pos < output.length; i++, pos++) output[pos] = output[pos - distance];
      }
      if (pos % 32768 === 0) bits.pos = Math.ceil(bits.pos / 16) * 16;
    }
  }
}
