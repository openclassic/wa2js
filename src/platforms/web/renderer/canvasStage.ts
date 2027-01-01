import type { Manifest } from "../../../engine/data/manifest.ts";
import type { Lookup, Mix, Paint, RenderFrame, StagePort, Wipe } from "../../../engine/ports/stage.ts";
import { projectScene } from "../../../engine/render/scene.ts";
import { RenderState } from "../../../engine/render/stageState.ts";
import { grade } from "../../../engine/render/grade.ts";
import { cameraSnapshot } from "../../../engine/core/camera.ts";
import { bitmap, previewSource, lookup, interim, chapter } from "./textures.ts";
import { paintItems, type CardWipe } from "./drawOverlays.ts";
import { Wipe as MaskWipe } from "./transitions.ts";
import { canvasWipe, type StageWipe } from "./builtinWipe.ts";
import { capture } from "./capture.ts";
export { grade };
export { characterCenter } from "../../../engine/render/plates.ts";
export { shakeOffset } from "../../../engine/render/shake.ts";
import { imageFailure, retryImage } from "./imageCache.ts";
import { beginLoad } from "../assets/loadStatus.ts";
import type { Runner } from "../../../engine/core/runner.ts";
import type { Chroma } from "../../../engine/core/types.ts";
import { paintExposure } from "./paintExposure.ts";
const WIDTH = 1280,
  HEIGHT = 720;
type Graded = { filter?: number[]; lighting?: number[]; chroma: Chroma; canvas: HTMLCanvasElement };

function layer(restored: () => void) {
  const canvas = document.createElement("canvas");
  canvas.addEventListener?.("contextrestored", restored);
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d", { alpha: false })!;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  return ctx;
}

export class CanvasRenderer implements StagePort {
  private readonly wake?: () => void;
  constructor(wake?: () => void) {
    this.wake = wake;
  }
  private buffersDirty = false;
  private restoreBuffers = () => {
    this.buffersDirty = true;
    this.recover = true;
    this.wake?.();
  };
  recover = false;
  private ctx?: CanvasRenderingContext2D;
  private manifest?: Manifest;
  private held?: HTMLCanvasElement;
  private accepted = 0;
  private slides = new WeakMap<Wipe, StageWipe>();
  private stageMask?: { descriptor: Wipe; wipe: MaskWipe };
  private cardWipe?: CardWipe;
  front = layer(this.restoreBuffers);
  back = layer(this.restoreBuffers);
  private frontPaint?: () => void;
  private backPaint?: () => void;
  private outgoingGrades = new Map<HTMLImageElement, Graded>();
  graded = new Map<HTMLImageElement, Graded>();

  bind(ctx: CanvasRenderingContext2D, m: Manifest) {
    if (this.ctx !== ctx) this.recover = true;
    this.ctx = ctx;
    this.manifest = m;
  }
  capture(frameId = this.accepted) {
    return frameId && frameId === this.accepted && this.ctx && !this.recover
      ? capture(this.ctx.canvas)
      : Promise.resolve(undefined);
  }
  finishTransition() {
    this.stageMask = undefined;
  }
  dispose() {
    this.finishTransition();
    this.cardWipe = undefined;
    this.ctx = undefined;
    this.frontPaint = this.backPaint = undefined;
    this.graded.clear();
    this.outgoingGrades.clear();
  }
  private plate(target: CanvasRenderingContext2D, items: Paint[], m: Manifest) {
    const graded = new Map<HTMLImageElement, Graded>();
    const texture = (image: HTMLImageElement, tone: string, chroma: Chroma, lighting?: number[]) => {
      const sceneCurve = m.curves?.[tone];
      if (!sceneCurve && !lighting && chroma === 256) return image;
      const saved = (target === this.front ? this.graded : this.outgoingGrades).get(image);
      if (saved && saved.filter === sceneCurve && saved.lighting === lighting && saved.chroma === chroma) {
        graded.set(image, saved);
        return saved.canvas;
      }
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const surface = canvas.getContext("2d")!;
      const recolour = () => {
        surface.drawImage(image, 0, 0);
        const pixels = surface.getImageData(0, 0, canvas.width, canvas.height);
        grade(pixels.data, sceneCurve, chroma, lighting);
        surface.putImageData(pixels, 0, 0);
      };
      recolour();
      canvas.addEventListener?.("contextrestored", () => {
        recolour();
        this.restoreBuffers();
      });
      graded.set(image, { filter: sceneCurve, lighting, chroma, canvas });
      return canvas;
    };

    // Keep the resolved sources for recovery, including interrupted ancestors.
    const sources = new Map<Paint, CanvasImageSource>();
    for (const item of items)
      if (item.op === "image") {
        const tone = item.tone;
        sources.set(
          item,
          tone
            ? texture(bitmap(item.tex), tone.curve ?? "", tone.chroma, m.curves?.[tone.actorLight ?? ""])
            : bitmap(item.tex),
        );
      }
    if (target === this.front) this.graded = graded;
    else this.outgoingGrades = graded;
    const resolve = (item: Paint) => sources.get(item)!;
    return () => {
      target.fillStyle = "black";
      target.fillRect(0, 0, WIDTH, HEIGHT);
      paintItems(target, items, resolve);
    };
  }
  private blend(ctx: CanvasRenderingContext2D, plan: Mix, front: HTMLCanvasElement, back: HTMLCanvasElement) {
    const { wipe, amount, alphaByte } = plan;
    if (this.stageMask?.descriptor !== wipe) this.stageMask = undefined;
    if (wipe?.kind === "mask") {
      this.stageMask ??= {
        descriptor: wipe,
        wipe: new MaskWipe(bitmap(wipe.mask), wipe.reverse ? 256 : 0, wipe.shader),
      };
      return this.stageMask.wipe.paint(ctx, front, amount, plan.delta);
    }
    if (wipe) {
      let paint = this.slides.get(wipe);
      if (!paint) this.slides.set(wipe, (paint = canvasWipe(wipe)!));
      return paint.paint(ctx, front, amount, back, plan);
    }
    ctx.globalAlpha = alphaByte / 255;
    ctx.drawImage(front, 0, 0);
    ctx.globalAlpha = 1;
  }
  // Freeze an interrupted blend into its own outgoing plate. On a lost
  // backing store, rebuild those inputs first, then repeat the same mix
  // before painting the incoming scene. Released at the end of the fade.

  private freezeBlend(plan: Mix) {
    const { back, front, backPaint, frontPaint } = this;
    const mix = () => this.blend(back, plan, front.canvas, back.canvas);
    mix();
    this.backPaint = () => {
      if (backPaint) backPaint();
      else {
        back.fillStyle = "black";
        back.fillRect(0, 0, WIDTH, HEIGHT);
      }
      frontPaint?.();
      mix();
    };
  }

  present(plan: RenderFrame) {
    const ctx = this.ctx,
      m = this.manifest;
    const { frameId } = plan;
    if (!ctx || !m || frameId <= this.accepted) return { frameId, accepted: false };
    this.recover = false;
    if (this.buffersDirty) {
      this.buffersDirty = false;
      this.backPaint?.();
      this.frontPaint?.();
    }

    let cardWipe: CardWipe | undefined;
    for (const pass of plan.passes) {
      switch (pass.op) {
        case "clear":
          ctx.clearRect(0, 0, WIDTH, HEIGHT);
          this.frontPaint = this.backPaint = undefined;
          for (const buffer of [this.front, this.back]) {
            buffer.fillStyle = "black";
            buffer.fillRect(0, 0, WIDTH, HEIGHT);
          }
          break;
        case "swap":
          this.outgoingGrades = this.graded;
          [this.front, this.back] = [this.back, this.front];
          this.backPaint = this.frontPaint;
          this.frontPaint = undefined;
          break;
        case "freeze":
          this.freezeBlend(pass.mix);
          break;
        case "plate": {
          const paint = this.plate(this[pass.target], pass.items, m);
          if (pass.target === "front") this.frontPaint = paint;
          else this.backPaint = paint;
          paint();
          break;
        }
        case "preview":
          ctx.drawImage(previewSource(pass.tex), 0, 0, WIDTH, HEIGHT);
          paintExposure(ctx, pass.light);
          break;
        case "restoreHeld":
          if (this.held) ctx.drawImage(this.held, 0, 0);
          paintExposure(ctx, pass.light);
          break;
        case "composite": {
          this.held = this.front.canvas;
          const { offset } = pass;
          ctx.clearRect(0, 0, WIDTH, HEIGHT);
          ctx.save();
          if (offset[0] || offset[1]) {
            ctx.fillStyle = "#000";
            ctx.fillRect(0, 0, WIDTH, HEIGHT);
            ctx.translate(...offset);
          }

          if (pass.mix.amount < 1) ctx.drawImage(this.back.canvas, 0, 0);
          else {
            this.backPaint = undefined;
            this.outgoingGrades.clear();
          }
          this.blend(ctx, pass.mix, this.front.canvas, this.back.canvas);
          paintItems(ctx, pass.items);
          ctx.restore();
          break;
        }
        case "card":
          ctx.save();
          cardWipe = paintItems(ctx, pass.items, undefined, this.cardWipe);
          ctx.restore();
          break;
      }
    }
    this.cardWipe = cardWipe;
    if (!plan.fading) this.finishTransition();
    this.accepted = frameId;
    return { frameId, accepted: true };
  }
}

// The synchronous session adapter owns the only camera write-back. The
// pixel backend receives commands and never sees script or save objects.
export class Stage {
  private simulation?: RenderState;
  private get state() {
    return (this.simulation ??= new RenderState(
      Math.floor(Math.random() * 2 ** 32),
      Math.floor(Math.random() * 2 ** 32),
    ));
  }
  private renderer = new CanvasRenderer();
  private owner?: Runner;
  private runnerId = 0;
  private loads = new ImageProgress();
  get front() {
    return this.renderer.front;
  }
  get back() {
    return this.renderer.back;
  }
  get graded() {
    return this.renderer.graded;
  }
  get messageOffset() {
    return this.state.messageOffset;
  }
  get fading() {
    return this.state.fading;
  }
  get frameReady() {
    return this.state.frameReady;
  }
  get loadingPlate() {
    return this.state.loadingPlate;
  }
  get loadingLayers() {
    return this.state.loadingLayers;
  }
  get hasLayers() {
    return this.state.hasLayers;
  }
  get needsRedraw() {
    return this.renderer.recover || this.state.needsRedraw;
  }
  restoreSurface() {
    this.renderer.recover = true;
  }
  capture() {
    return this.renderer.capture();
  }
  finishTransition(r?: Runner) {
    this.state.finishTransition(r ? projectScene(r, this.runnerId, "", true, 0) : undefined);
    this.renderer.finishTransition();
  }
  weatherSnapshot(r: Runner) {
    return this.state.weatherSnapshot(r);
  }
  dispose() {
    this.loads.finishLoad();
    this.renderer.dispose();
  }
  private readonly prioritizeAudio?: (runner: Runner, background: string) => boolean;
  private artwork?: (chapter: string, image: string) => void;
  constructor(
    prioritizeAudio?: (runner: Runner, background: string) => boolean,
    artwork?: (chapter: string, image: string) => void,
  ) {
    this.artwork = artwork;
    this.prioritizeAudio = prioritizeAudio;
  }
  snapshot(r: Runner) {
    return cameraSnapshot(r.camera, r.cameraMs);
  }
  draw(
    ctx: CanvasRenderingContext2D,
    r: Runner,
    m: Manifest,
    scope: string,
    animated: boolean,
    now = performance.now(),
    card?: { paints(): Paint[] } | null,
    restorePreview?: Lookup,
  ) {
    if (this.owner !== r) {
      this.owner = r;
      this.runnerId++;
    }
    this.renderer.bind(ctx, m);
    const scene = projectScene(r, this.runnerId, scope, animated, now, document.hidden, !!restorePreview);
    const { plan, cameraMs } = this.state.advance(
      scene,
      m,
      {
        image: lookup,
        restorePreview,
        interimPlate: interim,
        chapterPreview: this.prioritizeAudio
          ? (id) => (this.prioritizeAudio!(r, id) ? chapter(id) : undefined)
          : undefined,
      },
      this.renderer.recover,
    );
    if (card) plan.passes.push({ op: "card", items: card.paints() });
    r.cameraMs = cameraMs;
    this.loads.trackImages(this.runnerId, plan.waiting);
    const artwork = this.state.accept(plan, this.renderer.present(plan));
    if (artwork) this.artwork?.(scope, artwork);
    return plan.backgroundIds;
  }
}

export class ImageProgress {
  private waiting: string[] = [];
  private progress?: {
    runner: number;
    path: string;
    paths: Set<string>;
    load: ReturnType<typeof beginLoad>;
    failed: boolean;
    done: number;
  };
  finishLoad() {
    this.progress?.load.finish();
    this.progress = undefined;
  }
  // Only count required layers which were actually pending at this cut.
  // A decoded preview is already playable. Its eventual lossless upgrade
  // and all speculative transfers stay silent.
  trackImages(runner: number, pathsWaiting: string[]) {
    this.waiting = pathsWaiting;
    const waiting = new Set(pathsWaiting);
    if (!waiting.size) {
      if (this.progress) this.finishLoad();
      return;
    }
    const paths = [...waiting],
      failed = paths.find((path) => imageFailure(path));
    let current = this.progress;
    if (
      !current ||
      current.runner !== runner ||
      (failed && current.path !== failed) ||
      (!failed && current.failed) ||
      paths.some((path) => !current!.paths.has(path))
    ) {
      this.finishLoad();
      const path = failed ?? paths[0],
        load = beginLoad("image", path);
      this.progress = current = {
        runner,
        path,
        paths: new Set(paths),
        load,
        failed: false,
        done: -1,
      };
    }
    if (failed && !current.failed) {
      current.failed = true;
      current.load.fail(imageFailure(failed)!, () => {
        if (this.progress !== current) return;
        for (const path of this.waiting) retryImage(path);
        this.finishLoad();
      });
    }
    const done = current.paths.size - waiting.size;
    if (!failed && current.done !== done && current.paths.size > 1) {
      current.done = done;
      current.load.progress(done, current.paths.size);
    }
  }
}
