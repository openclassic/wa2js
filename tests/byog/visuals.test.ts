import { passage } from "../../src/engine/core/text.ts";
import { test, expect } from "vite-plus/test";
import { effect } from "../../tools/byog/effects.ts";
import { pageCue } from "../../src/engine/render/pageCue.ts";
import { grade } from "../../src/engine/render/grade.ts";
import { maskAlpha, wipeProgress } from "../../src/engine/render/transitions.ts";
import { maskName } from "../../src/engine/core/mask.ts";
import { CalendarPlan } from "../../src/engine/render/cards.ts";
import { interludePlan } from "../../src/engine/core/interludeScript.ts";
import { Runner } from "../../src/engine/core/runner.ts";
import { newRoute } from "../../src/engine/core/flow.ts";
import type { Animation } from "../../src/engine/core/overlays.ts";

test("INAS waits respect frame duration, loop, cue choice and opacity cap", () => {
  const anim: Animation = {
    fps: 60,
    ticks: 3,
    frames: [
      [1, 1, 28, 28, -15, -15, 2],
      [31, 1, 28, 28, -15, -15, 1],
    ],
  };
  const bank = { page_01: anim, page_02: anim };
  expect(pageCue(undefined, false, 3)).toBeUndefined();
  expect(pageCue(bank, false, 0)).toMatchObject({ name: "page_01", alpha: 0, dx: -15, dy: -15 });
  expect(pageCue(bank, true, 1.99)).toMatchObject({ name: "page_02", x: 1 });
  expect(pageCue(bank, true, 2)?.x).toBe(31);
  expect(pageCue(bank, true, 3)?.x).toBe(1);
  expect(pageCue(bank, true, 15)?.alpha).toBe(127);
  expect(pageCue(bank, true, 33)?.alpha).toBe(255);
});
test("AMP applies lighting before RGB and composite, preserving transparency", () => {
  const rgb = Array.from({ length: 768 }, (_, i) => (i + 1 + Math.floor(i / 256)) % 256);
  const inv = Array.from({ length: 256 }, (_, i) => 255 - i);
  const data = new Uint8ClampedArray([10, 20, 30, 42, 4, 5, 6, 0]);
  grade(data, [...inv, ...rgb, ...inv], 256, inv);
  expect([...data]).toEqual([9, 18, 27, 42, 4, 5, 6, 0]);
  grade(data, rgb, 0);
  expect([...data]).toEqual([17, 18, 19, 42, 4, 5, 6, 0]);
});
test("mask selector survives lowering, inversion and all four pixel shader slopes", () => {
  expect(maskName(424)).toBe("f0040_mask");
  for (const [shader, gain] of [1, 2, 4, 32].entries()) {
    const words = [424, 1060, 1, 120, shader, 0, 0, 1280, 720].flatMap((n) => [5, 3, n]);
    const rec = effect(146, words, 0, {})!;
    const runner = new Runner();
    runner.load("1001", "", { entry: { 0: 0 }, ops: [{ t: "effect", rec }] }, newRoute());
    runner.step(true);
    expect(runner.transition?.shader ?? 0).toBe(shader);
    for (const n of [0, 1, 64, 128, 192, 254, 255]) {
      const expected = Math.max(
        0,
        Math.min(255, Math.round(gain * (n - 255 + (127 * 255 * [2, 1.5, 1.25, 1.125][shader]) / 256))),
      );
      expect(maskAlpha(n, 0.5, false, shader)).toBe(expected);
      expect(maskAlpha(255 - n, 0.5, true, shader)).toBe(expected);
      expect(maskAlpha(n, 1, true, shader)).toBe(255);
    }
  }
});
test("busy polls own mask timing, completion and cancellation", () => {
  expect(wipeProgress(1500, 2000, 59)).toBeCloseTo(0.5);
  expect(wipeProgress(0, 2000, 119)).toBe(1);
  expect(wipeProgress(20, 0, 1)).toBe(1);
  expect(wipeProgress(500, 2000)).toBeCloseTo(0.25);
});
test("calendar retirement and CATCH labels have independent clocks", () => {
  const plan = new CalendarPlan({ scene: "2001", y: 2010, m: 11, d: 24, dow: -1, mode: 1 });
  plan.advance((45 * 1000) / 60);
  expect(plan.commands([]).filter((c) => c.op === "fill")).toHaveLength(3);
  plan.advance((136 * 1000) / 60);
  expect(plan.commands([]).every((c) => "alpha" in c && c.alpha === 0)).toBe(true);
  expect(interludePlan(100)).toMatchObject({ wipeAt: 162, wipeFrames: 135, code: 206 });
  expect(interludePlan(102)).toMatchObject({ wipeAt: 167, weather: { kind: 4 } });
  expect(interludePlan(101).frames).toBeGreaterThan(interludePlan(100).frames);
});

test("the text terminator selects page_02, including the last novel paragraph", () => {
  for (const [novel, source, paragraph, inlineWait] of [
    [false, "end", 0, false],
    [false, "click\\k", 0, true],
    [true, "first\\ksecond", 0, true],
    [true, "first\\ksecond", 1, false],
    [true, "first\\ksecond\\k", 1, true],
  ] as const) {
    const runner = new Runner();
    runner.load(
      "1001",
      "," + source,
      { ops: [{ t: "line", token: 1 }], entry: { 0: 0 }, pages: { 0: { novel, before: [] } } },
      newRoute(),
    );
    runner.paragraph = paragraph;
    expect(passage(runner).inlineWait).toBe(inlineWait);
  }
});
