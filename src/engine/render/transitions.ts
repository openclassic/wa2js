import type { Wipe, Mix } from "../ports/stage.ts";
import { VISUAL_EPSILON_MS } from "../core/overlays.ts";
const FRAME = 1000 / 60;

// Retain sub-frame interpolation on fast displays, but treat the end of
// a script tick identically when compositing, interrupting or retiring it.
export function transitionProgress(elapsed: number, duration: number) {
  if (!duration || elapsed + VISUAL_EPSILON_MS >= duration) return 1;
  const boundary = Math.round(elapsed / FRAME) * FRAME;
  return (Math.abs(elapsed - boundary) < VISUAL_EPSILON_MS ? boundary : elapsed) / duration;
}
/**
 * Verified by static inspection of the supplied WA2.exe and WA2_chs.exe
 * (same code in both releases). Transition dispatch 0x40BA3D..0x40BA79
 * uses floor(255 * elapsedFrames / durationFrames) for the vertex alpha.
 * Interpolate in time so 60 Hz and high-refresh rendering have equal duration.
 */
export function alphaAt(amount: number) {
  // An exact frame boundary can arrive a few ulps early when subtracting
  // two DOM timestamps. Keep integer checkpoints aligned with 0x40ba51.
  return Math.floor(255 * amount + 1e-9);
}
// The 104 story mask calls and CATCH all set operand 5 to zero.
// The exported grayscale level holds the original alpha channel.
// 0x4407BD handles indexed palettes, 0x440E80 inverts BGRA bytes.
// The first shader (grp.pak pf00.psh) adds the constant from 0x40BFD7
// to the normalized mask. The final frame replaces the plate outright.
export function offset(amount: number) {
  const step = Math.floor(amount * 255 + 1e-9);
  return Math.round(255 * (step / 128 - 1));
}

// 40bff1..40c048 uses constants 1.5, 1.25 and 1.125. pf03
// follows add_x4 with add_x4 r0.a,r0.a,r0.a (another factor of 8).
export function maskAlpha(level: number, amount: number, reverse: boolean, shader = 0) {
  if (amount >= 1) return 255;
  const mask = reverse ? 255 - level : level;
  const bias = shader === 0 ? offset(amount) : 255 * ((alphaAt(amount) / 256) * (1 + 1 / (1 << shader)) - 1);
  const gain = shader === 3 ? 32 : 1 << shader;
  return Math.max(0, Math.min(255, Math.round((mask + bias) * gain)));
}

// The image updater increments before drawing (40b8ce). LSCR's first
// busy poll is one update after dispatch. Wall time is the fallback for
// nonblocking cues and hosts that do not supply a VM clock.
export function wipeProgress(elapsed: number, duration: number, tick?: number) {
  return tick === undefined || !duration
    ? transitionProgress(elapsed, duration)
    : Math.min(1, ((tick + 1) * FRAME) / duration);
}

export function builtin(code?: number, frames = 30): Wipe | undefined {
  if (code === 12) return { kind: "zoom" };
  if (code === 17)
    return {
      kind: "slide",
      frames,
      steps: Array.from({ length: frames }, (_, i) => {
        const alphaByte = Math.floor((255 * (i + 1)) / frames);
        return { alphaByte, boundary: Math.floor((720 * (256 - alphaByte) ** 2) / 65536) };
      }),
    };
}
export function mix(amount: number, wipe?: Wipe): Mix {
  const base = { amount, alphaByte: alphaAt(amount), wipe };
  switch (wipe?.kind) {
    case "mask":
      return { ...base, delta: offset(amount) };
    case "zoom":
      return { ...base, scale: 2 - (1 - amount) ** 2 };
    case "slide":
      return { ...base, targetTick: Math.floor(amount * wipe.frames + 1e-9) };
    default:
      return base;
  }
}
