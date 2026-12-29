import { builtin, mix } from "../../../engine/render/transitions.ts";
import type { Mix, Wipe } from "../../../engine/ports/stage.ts";
export { alphaAt } from "../../../engine/render/transitions.ts";
/**
 * The stage already contains the outgoing plate. Supply the untransformed
 * plate when painting into a shaken viewport. A transition interrupted by
 * another image instead draws back into the outgoing plate itself.
 */
export interface StageWipe {
  paint(
    ctx: CanvasRenderingContext2D,
    front: HTMLCanvasElement,
    amount: number,
    back?: HTMLCanvasElement,
    plan?: Mix,
  ): void;
}

const width = 1280,
  height = 720;

// 0x40BB7F: zoom the old layer around (640,360), crossfade the new one.
const zoom: StageWipe = {
  paint(ctx, front, amount, back = ctx.canvas, plan = mix(amount, { kind: "zoom" })) {
    if (amount <= 0) return;
    if (amount >= 1) return ctx.drawImage(front, 0, 0);
    const scale = plan.scale!;
    const w = width * scale,
      h = height * scale;
    ctx.save();
    ctx.drawImage(back, (width - w) / 2, (height - h) / 2, w, h);
    ctx.globalAlpha = plan.alphaByte / 255;
    ctx.drawImage(front, 0, 0);
    ctx.restore();
  },
};

// 1004 PC965. The windowed client uses D3DSWAPEFFECT_COPY (0x4449d8).
// The screen clear at 0x442225 is conditional. With no shake or explicit
// clear here, the two shifted plates blend onto the last presented pixels.
// Keep only the scene in this history, independent of the viewport and UI.
function up(wipe: Extract<Wipe, { kind: "slide" }>): StageWipe {
  let history: CanvasRenderingContext2D | undefined,
    tick = 0;
  return {
    paint(ctx, front, amount, back = ctx.canvas, plan = mix(amount, wipe)) {
      if (amount <= 0) return;
      if (amount >= 1) return ctx.drawImage(front, 0, 0);
      const target = plan.targetTick!;
      if (!history) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        history = canvas.getContext("2d", { alpha: false })!;
        // Replay the retained sliding frames up to the current script tick.
        canvas.addEventListener?.("contextrestored", () => {
          tick = 0;
        });
      }
      if (!tick || tick > target) {
        history.drawImage(back, 0, 0);
        tick = 0;
      }
      // Apply each native tick once, even if rAF repeats or misses it.
      // 0x40BE4B and 0x40BF06 assign both plates the same vertex alpha.
      while (tick < target) {
        tick++;
        const { alphaByte: alpha, boundary } = wipe.steps[tick - 1];
        history.globalAlpha = alpha / 255;
        history.drawImage(back, 0, boundary - height);
        history.drawImage(front, 0, boundary);
      }
      history.globalAlpha = 1;
      ctx.drawImage(history.canvas, 0, 0);
    },
  };
}

export function makeBuiltinWipe(code?: number, frames = 30): StageWipe | undefined {
  return canvasWipe(builtin(code, frames));
}
export function canvasWipe(wipe?: Wipe) {
  return wipe?.kind === "zoom" ? zoom : wipe?.kind === "slide" ? up(wipe) : undefined;
}
