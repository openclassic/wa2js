import { afterEach, expect, test, vi } from "vite-plus/test";
import type { Manifest } from "../src/engine/data/manifest";
import type { Paint, Pass, RenderFrame, Wipe } from "../src/engine/ports/stage";
import { mix } from "../src/engine/render/transitions";
import { CanvasRenderer } from "../src/platforms/web/renderer/canvasStage";
import { InterludeLayer } from "../src/platforms/web/renderer/interlude";
import { handle } from "../src/platforms/web/renderer/textures";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  // Each new canvas pair reads the source once. Keep the decoded mask alive throughout.
  const reads = vi.fn(() => ({ data: new Uint8ClampedArray(4) }));
  const ctx = {
    canvas: {},
    save() {},
    restore() {},
    drawImage() {},
    clearRect() {},
    fillRect() {},
    getImageData: reads,
    putImageData() {},
  } as unknown as CanvasRenderingContext2D;
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => ctx }) });
  const mask = handle("mask", { naturalWidth: 1280, naturalHeight: 720 } as HTMLImageElement)!;
  const manifest = { bgs: {} } as Manifest;
  const renderer = new CanvasRenderer();
  renderer.bind(ctx, manifest);
  let frameId = 0;
  const present = (passes: Pass[], fading = false) =>
    renderer.present({ frameId: ++frameId, passes, fading } as RenderFrame);
  const masked = (code: number): Paint => ({ op: "masked", mask, tex: mask, code, amount: 0.5, delta: 0 });
  return { renderer, present, ctx, manifest, reads, mask, masked };
}

test("stage masks follow the transition descriptor and release on completion, skip and disposal", () => {
  const { renderer, present, ctx, manifest, reads, mask } = setup();
  const fade: Wipe = { kind: "mask", mask, reverse: false };
  const draw = (wipe?: Wipe) =>
    present([{ op: "composite", mix: mix(wipe ? 0.5 : 1, wipe), offset: [0, 0], items: [] }], !!wipe);
  draw(fade);
  draw(fade);
  expect(reads).toHaveBeenCalledTimes(1);
  draw({ ...fade });
  expect(reads).toHaveBeenCalledTimes(2);
  draw();
  expect(renderer["stageMask"]).toBeUndefined();
  draw(fade);
  renderer.finishTransition();
  expect(renderer["stageMask"]).toBeUndefined();
  draw(fade);
  renderer.dispose();
  expect(renderer["stageMask"]).toBeUndefined();
  renderer.bind(ctx, manifest);
  draw(fade);
  expect(reads).toHaveBeenCalledTimes(5);
});

test("card masks reuse only the active mask and polarity", () => {
  const { renderer, present, reads, masked } = setup();
  const card = (...items: Paint[]) => present([{ op: "card", items }]);
  card(masked(0));
  card(masked(128));
  expect(reads).toHaveBeenCalledTimes(1);
  card(masked(256));
  expect(reads).toHaveBeenCalledTimes(2);
  card();
  expect(renderer["cardWipe"]).toBeUndefined();
  card(masked(256));
  present([]);
  expect(renderer["cardWipe"]).toBeUndefined();
  card(masked(256));
  expect(reads).toHaveBeenCalledTimes(4);
  renderer.dispose();
  expect(renderer["cardWipe"]).toBeUndefined();
});

test("standalone interlude releases its mask when the wipe ends or the layer is disposed", () => {
  const { ctx, manifest, reads, masked } = setup();
  const layer = new InterludeLayer(100, manifest, "root");
  layer.paints = () => [masked(0)];
  layer.draw(ctx);
  layer.draw(ctx);
  expect(reads).toHaveBeenCalledTimes(1);
  layer.paints = () => [];
  layer.draw(ctx);
  expect(layer["cardWipe"]).toBeUndefined();
  layer.paints = () => [masked(128)];
  layer.draw(ctx);
  expect(reads).toHaveBeenCalledTimes(2);
  layer.dispose();
  expect(layer["cardWipe"]).toBeUndefined();
});
