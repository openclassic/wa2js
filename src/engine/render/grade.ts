import type { Chroma } from "../core/types.ts";

// Both clients apply the channel curve first, then the composite curve
// (0x439160, 0x4392f0). The fifth AMP table never modifies texture alpha.
function mapLevel(lut: number[], channel: number, input: number) {
  if (lut.length === 256) return lut[input];
  if (lut.length === 768) return lut[channel * 256 + input];
  if (lut.length === 1280) return lut[lut[(channel + 1) * 256 + input]];
  return input;
}

/** The 32-bit loader runs chroma, the per-plate lighting table for actors,
 * then the explicit scene curve (0x441646, 0x4416b5 and 0x441724).
 * Precompose the mappings rather than doing two full passes per texture. */
export function grade(
  data: Uint8ClampedArray,
  lut: number[] | undefined,
  chroma: Chroma,
  lighting?: number[],
) {
  const monochrome = chroma === 0;
  const table = new Uint8Array(768);
  for (let c = 0; c < 3; c++)
    for (let n = 0; n < 256; n++) {
      // The 255 mode uses floor(255*n/256), before both AMP lookups.
      const channel = chroma === 255 ? (255 * n) >> 8 : n;
      const lit = lighting ? mapLevel(lighting, c, channel) : channel;
      table[c * 256 + n] = lut ? mapLevel(lut, c, lit) : lit;
    }
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    // 0x4388a0 uses a truncated 77/151/28 luminance for SetChromaMode(0).
    const l = monochrome ? (77 * data[i] + 151 * data[i + 1] + 28 * data[i + 2]) >> 8 : 0;
    data[i] = table[monochrome ? l : data[i]];
    data[i + 1] = table[256 + (monochrome ? l : data[i + 1])];
    data[i + 2] = table[512 + (monochrome ? l : data[i + 2])];
  }
}

// Reference channel math for hosts implementing the four opaque-stage blend modes.
export function blendChannel(mode: 1 | 3 | 4 | 6, source: number, dest: number, opacity: number) {
  const a = Math.max(0, Math.min(255, Math.floor(255 * opacity + 1e-9))) / 255;
  if (mode === 6) return Math.round((source * dest) / 255);
  const retained = mode === 4 ? 1 - source / 255 : mode === 3 ? 1 : 1 - a;
  return Math.min(255, Math.round(dest * retained + source * a));
}
export function exposeChannel(value: number, light: number) {
  const byte = (n: number) => Math.max(0, Math.min(255, Math.trunc(n)));
  return byte(Math.round((value * byte(2 * light)) / 255) + byte(2 * light - 256));
}
