import { test, expect } from "vite-plus/test";
import { Runner } from "../../src/engine/core/runner";
import { applyOverlay } from "../../src/engine/core/overlays";
import { RenderState } from "../../src/engine/render/stageState";
import { projectScene } from "../../src/engine/render/scene";
import { TitleSnow } from "../../src/engine/render/titleSnow";
import { CalendarPlan, InterludePlan } from "../../src/engine/render/cards";
import { grade, blendChannel, exposeChannel } from "../../src/engine/render/grade";
import { mix, builtin, maskAlpha, transitionProgress } from "../../src/engine/render/transitions";
import { readFlight } from "../../src/engine/render/weatherFlight";
import { WeatherField } from "../../src/engine/render/weatherField";
import type { Manifest } from "../../src/engine/data/manifest";
import type { Paint, RenderFrame } from "../../src/engine/ports/stage";

const catalog: Manifest = {
  scripts: { root: [] },
  icScenes: [],
  movies: {},
  sound: { bgm: {}, se: {}, sample: "" },
  bgs: {
    root: ["weather", "snow", "rain", "room", "f0000", "mist", "sakura1_2", "sakura2", "sakura3"],
    bak: ["b100001"],
  },
  sprites: { root: ["actor", "face"] },
  curves: { b100001: [1] },
};
const image = (id: string) => ({
  id,
  generation: 1,
  width: id.includes("sprites") ? 120 : 1600,
  height: 720,
});
const snow = { kind: 3, count: 128, sx: 5, sy: 10, enabled: true, filled: true };
function setup() {
  const r = new Runner(),
    state = new RenderState(42, 73);
  r.bg = "room";
  r.sprites = { a: "actor.tga" };
  r.positions = { a: 1 };
  const pending = new Set<string>();
  const sample = (ms: number, id = 1, animated = true, restore = false, hidden = false, recover = false) => {
    const scene = projectScene(r, id, "root", animated, ms, hidden, restore);
    const before = r.cameraMs;
    const { plan, cameraMs } = state.advance(
      scene,
      catalog,
      { image: (key) => (pending.has(key) ? null : image(key)) },
      recover,
    );
    expect(r.cameraMs).toBe(before);
    r.cameraMs = cameraMs;
    return plan;
  };
  return { r, state, sample, pending };
}
function screen(plan: RenderFrame) {
  const pass = plan.passes.find((p) => p.op === "composite");
  if (!pass || pass.op !== "composite") throw Error("Missing composite");
  return pass;
}
function paints(plan: RenderFrame) {
  return plan.passes.flatMap((p) => ("items" in p ? p.items : []));
}
test("split snow and camera converge at 30/60/90/144 Hz and after dropped frames", () => {
  function run(hz: number) {
    const { r, state, sample } = setup();
    r.weather = { ...snow };
    r.transition = { code: 17, frames: 120 };
    r.camera.pan = { x: 256, y: 0, frames: 120 };
    sample(1000);
    for (let i = 1; i < hz; i++) sample(1000 + (i * 1000) / hz);
    const frame = sample(2000),
      saved = state.weatherSnapshot(r)!;
    expect(readFlight(saved)?.getUint32(4, true)).toBe(60);
    expect(r.cameraMs).toBeCloseTo(1000);
    expect(screen(frame).mix.targetTick).toBe(60);
    expect(paints(frame).map((x) => x.op)).toEqual(["image", "particles", "image", "particles", "exposure"]);
    expect(paints(frame)[0]).toMatchObject({ dst: [-128, 0, 1600, 720] });
    expect(sample(2000).passes).toEqual(frame.passes);
    expect(sample(2000, 1, true, false, false, true).passes).toEqual(frame.passes);
    expect(state.weatherSnapshot(r)).toEqual(saved);
    return frame.passes;
  }
  const baseline = run(60);
  for (const hz of [10, 30, 90, 144]) expect(run(hz)).toEqual(baseline);
});
test("copyBack and front only sample, static prefill never mutates the saved flight", () => {
  const weather = { ...snow, filled: false };
  const field = new WeatherField(weather, true, catalog, "root", 42);
  const items: Paint[] = [];
  field.behind(items, image, 6, true);
  field.above(items, image, 6, true);
  expect(field.snapshot()).toEqual(weather);
  const { r, state, sample } = setup();
  r.weather = weather;
  expect(paints(sample(100, 1, false)).some((p) => p.op === "particles")).toBe(true);
  expect(state.weatherSnapshot(r)).toEqual(weather);
  expect(r.cameraMs).toBe(Infinity);
});
test("a pending pan uses its own 250ms cap, hidden pause and original cut deadline", () => {
  const { r, sample, pending } = setup();
  pending.add("assets/bgs/root/room.png");
  r.camera.pan = { x: 160, y: 0, frames: 60 };
  r.transition = { code: 12, frames: 60 };
  expect(sample(100).frameReady).toBe(false);
  sample(550);
  expect(r.cameraMs).toBe(250);
  sample(600, 1, true, false, true);
  expect(r.cameraMs).toBe(250);
  pending.clear();
  expect(screen(sample(650)).mix).toMatchObject({ amount: 550 / (60 * (1000 / 60)), scale: 2 - 0.45 ** 2 });
  expect(r.cameraMs).toBe(300);
  expect(sample(1100).fading).toBe(false);
});
test("skip applies only to the same cue and pending target, identical new cues remain independent", () => {
  const { r, state, sample, pending } = setup();
  r.transition = { code: 384, frames: 30 };
  pending.add("assets/bgs/root/f0000.png");
  expect(sample(50).frameReady).toBe(false);
  state.finishTransition(projectScene(r, 1, "root", true, 50));
  expect(sample(70).fading).toBe(false);
  pending.clear();
  r.bg = "snow";
  r.transition = { ...r.transition };
  expect(screen(sample(100)).mix.wipe).toMatchObject({ kind: "mask", reverse: true });
  r.bg = "rain";
  r.transition = { code: 17, frames: 30 };
  expect(sample(350).passes[0]).toMatchObject({ op: "freeze", mix: { amount: 0.5, alphaByte: 127 } });
  expect(screen(sample(600)).mix.targetTick).toBe(15);
});
test("cross-save resets held actors and rejects stale artwork receipts and late decodes", () => {
  const { r, sample, pending, state } = setup();
  const old = sample(10);
  expect(old.artworkCandidate).toContain("room");
  r.bg = "snow";
  r.sprites = { a: "face.tga" };
  pending.add("assets/bgs/root/snow.png");
  pending.add("assets/sprites/root/face.png");
  expect(sample(20, 2, true, true).passes).toEqual([{ op: "clear" }]);
  expect(state.accept(old, { frameId: old.frameId, accepted: true })).toBeUndefined();
  pending.delete("assets/bgs/root/snow.png");
  const partial = sample(40, 2, true, true);
  expect(paints(partial).map((i) => i.op)).toEqual(["image", "exposure"]);
  expect(partial.loadingPlate).toBe(true);
  expect(state.accept(partial, { frameId: partial.frameId, accepted: false })).toBeUndefined();
  r.sprites = {};
  const ready = sample(60, 2);
  expect(state.accept(ready, { frameId: ready.frameId, accepted: true })).toContain("snow");
  pending.clear();
  expect(paints(sample(80, 2)).some((i) => "tex" in i && i.tex.id.includes("face"))).toBe(false);
});
test("actor tone, slot, priority, alpha, shake flags and foreground exposure order", () => {
  const { r, sample } = setup();
  r.bg = "b100001";
  r.filter = "Sepia";
  r.tod = 2;
  r.sprites.b = "face.tga";
  r.positions.b = 0;
  r.spriteStyle = { a: { priority: 1, alpha: 128 }, b: { priority: 0 } };
  r.shake = { type: 1, direction: 0, strength: 6, frames: 30, flags: 512, amount: 32, wait: false };
  for (const [slot, z] of [5, 12].entries())
    applyOverlay(r.layers, { ev: "overlay", action: "show", name: "mist", slot, z }, 0);
  const plan = sample(100);
  expect(screen(plan).offset).toEqual([0, -6]);
  expect(plan.messageOffset).toEqual([0, -6]);
  expect(paints(plan)[1]).toMatchObject({ dst: [292, 0] });
  expect(paints(plan)[2]).toMatchObject({
    dst: [580, 0],
    alpha: 0.5,
    tone: { curve: "sepia", actorLight: "b100001" },
  });
  expect(screen(plan).items.map((i) => i.op)).toEqual(["overlay", "exposure", "overlay"]);
});
test("grade and channel arithmetic keep transparent bytes, inverse smoke, multiply and saturation", () => {
  const rgba = new Uint8ClampedArray([255, 0, 0, 99, 42, 1, 4, 0]);
  const lut = Array.from({ length: 256 }, (_, i) => 255 - i);
  grade(
    rgba,
    lut,
    0,
    Array.from(lut, (_, i) => i >> 1),
  );
  expect([...rgba]).toEqual([217, 217, 217, 99, 42, 1, 4, 0]);
  expect([1, 3, 4, 6].map((mode) => blendChannel(mode as 1 | 3 | 4 | 6, 153, 100, 0))).toEqual([
    100, 100, 40, 60,
  ]);
  expect([exposeChannel(200, 64), exposeChannel(200, 191)]).toEqual([100, 255]);
});
test("native wipe checkpoints are stable across repeats and missed ticks", () => {
  const wipe = builtin(17, 30);
  expect(mix(0.5, wipe)).toMatchObject({ targetTick: 15, alphaByte: 127 });
  expect(wipe?.kind === "slide" && wipe.steps[14]).toEqual({ alphaByte: 127, boundary: 182 });
  expect(transitionProgress(500 - 1e-8, 500)).toBe(1);
  expect([false, true].map((reverse) => maskAlpha(100, 0.5, reverse))).toEqual([98, 153]);
});
test("dates use fallback then sheets at the same pose, CATCH reports each sound once", () => {
  const date = new CalendarPlan({ scene: "2003", y: 2011, m: 2, d: 3, dow: 4, mode: 1 });
  date.advance(1000);
  expect(date.commands([]).pop()?.op).toBe("label");
  expect(date.commands(date.urls.map(image)).filter((i) => i.op === "image").length).toBeGreaterThan(3);
  const logo = new InterludePlan(0, catalog, "root", 42);
  expect(logo.commands([], image, true)[0]).toMatchObject({ op: "fill", color: "#fefefe" });
  expect(logo.advance(2000)).toBe(9800);
  expect(logo.advance(0)).toBeUndefined();
  const paints = logo.commands(["a", "b", "c", "d"].map(image), image, false);
  expect(paints.map((p) => p.op)).toEqual([
    "fill",
    "particles",
    "image",
    "image",
    "image",
    "image",
    "particles",
    "exposure",
  ]);
});
test("title profiles are seeded, rate limited, and resume without a catch-up burst", () => {
  for (const light of [true, false]) {
    const title = new TitleSnow(light, 1234),
      copy = new TitleSnow(light, 1234);
    const start = title.sample(100, catalog, image);
    expect(start).toEqual(copy.sample(100, catalog, image));
    expect(title.sample(100, catalog, image)).toBeUndefined();
    expect(!!title.sample(117, catalog, image)).toBe(!light);
    const pause = title.sample(150, catalog, image);
    title.resume();
    expect(title.sample(5000, catalog, image)).toEqual(pause);
  }
});

test("cold restore only paints the matching preview with the new exposure", () => {
  const { r, state, sample } = setup();
  sample(100);
  r.bg = "snow";
  const scene = projectScene(r, 2, "root", true, 110, false, true);
  const pending = state.advance(scene, catalog, { image: () => null, restorePreview: image });
  expect(pending.plan.passes).toEqual([
    { op: "clear" },
    { op: "preview", tex: image("assets/bgs/root/snow.png"), light: scene.light },
  ]);
  expect(pending.plan.artworkCandidate).toBeUndefined();
  const ready = state.advance(scene, catalog, { image });
  expect(ready.plan.fading).toBe(false);
  expect(ready.plan.artworkCandidate).toContain("snow");
});

test("all four particle layouts retain fractional ticks and resume byte for byte", () => {
  for (const [kind, stride] of [
    [1, 15],
    [3, 14],
    [4, 25],
    [6, 23],
  ]) {
    const weather = { ...snow, kind };
    const sim = new WeatherField(weather, true, catalog, "root", 32);
    sim.above([], () => null, 20.5, false);
    const saved = sim.snapshot();
    const bytes = readFlight(saved)!;
    expect(bytes.byteLength).toBe(20 + stride * saved.live!);
    expect(bytes.getFloat64(12, true)).toBe(0.5);
    const next = new WeatherField(saved, true, catalog, "root", 987);
    next.above([], image, 6, false);
    expect(next.snapshot()).toEqual(saved);
    const before: Paint[] = [],
      after: Paint[] = [];
    sim.above(before, image, 3.5, false);
    next.above(after, image, 3.5, false);
    expect(after).toEqual(before);
    expect(next.snapshot()).toEqual(sim.snapshot());
  }
});
