import { bgUrl, type Manifest } from "../data/manifest.ts";
import type { RenderScene } from "./scene.ts";
import type { StageAssets, Texture, RenderFrame, Pass, Paint, Wipe, Presented } from "../ports/stage.ts";
import { plateKey, arrangeActors, actorLight } from "./plates.ts";
import { mix, builtin, wipeProgress } from "./transitions.ts";
import { platePass, type Plate } from "./composition.ts";
import type { Chroma } from "../core/types.ts";
import { shakeOffset } from "./shake.ts";
import { WeatherField } from "./weatherField.ts";
import { weatherSheets } from "../core/weather.ts";
import { drawOverlays, prepareOverlays } from "./overlays.ts";
import { cameraRect, sampleCamera, type Camera } from "../core/camera.ts";
import { maskName } from "../core/mask.ts";
const WIDTH = 1280,
  HEIGHT = 720;
const FRAME = 1000 / 60;

export class RenderState {
  private owner?: number;
  private replacingOwner = false;
  private frameId = 0;
  private cameraMs = 0;
  private weatherSeed: number;
  private shakeSeed: number;
  constructor(weatherSeed = 1, shakeSeed = 2) {
    this.weatherSeed = weatherSeed;
    this.shakeSeed = shakeSeed;
  }
  private backgroundTone?: {
    runner: number;
    stems: RenderScene["bgStems"];
    url?: string;
    name: string;
    chroma: Chroma;
  };
  private key = "";
  private missing = "";
  private pendingArtwork?: string;
  private camera?: Camera;
  private moving = false;
  weatherSnapshot(r: Pick<RenderScene, "weather">) {
    if (r.weather && !r.weather.enabled && r.weather.flight) {
      const { flight, ...inactive } = r.weather;
      return inactive;
    }
    if (this.field && this.field.state === r.weather) return this.field.snapshot();
    return r.weather ? { ...r.weather } : null;
  }
  private started = 0;
  private duration = 0;
  private transition?: RenderScene["transition"];
  private skipped?: { cue: RenderScene["transition"]; key: string };
  private wipe?: Wipe;
  private shake?: RenderScene["shake"];
  private shaking?: { start: number; seed: number };
  messageOffset: [number, number] = [0, 0];
  private lastTime = 0;
  private field?: WeatherField;
  private split = false;

  private repaintWeather?: Plate;
  private sharedRear?: Plate;
  private outgoing?: Plate;
  private held?: { runner: number; light: RenderScene["light"] };
  private still?: { plate: RenderState["presented"]; light: string };
  private decoding?: RenderScene;
  private outgoingRain?: WeatherField;
  // A usable frame can still have outstanding actors or overlays.
  frameReady = false;
  private presented?: { runner: number; background?: string; actors: Map<string, Texture> };
  // The visual cue starts with the script, even if its pixels arrive late.
  private pendingCut?: {
    runner: number;
    key: string;
    cue: RenderScene["transition"];
    camera: RenderScene["camera"];
    at: number;
  };
  private readonly waiting = new Set<string>();
  private redrawLayers = false;
  hasLayers = false;
  loadingLayers = false;
  fading = false;
  get loadingPlate() {
    return !!this.decoding;
  }
  finishTransition(r = this.decoding) {
    // A wait can be dismissed before the first animation frame or while
    // its textures are in flight. Do not start that cue again on decode.
    this.skipped = r ? { cue: r.transition, key: plateKey(r) } : undefined;
    this.duration = 0;
    this.fading = false;
    this.sharedRear = undefined;
    this.outgoing = undefined;
    this.outgoingRain = undefined;
    this.wipe = undefined;
  }

  // Text, choice highlighting and music are independent of the canvas.
  // Keep polling until every layer is ready, including delayed image retries.
  get needsRedraw() {
    return !!(
      this.waiting.size ||
      this.redrawLayers ||
      this.decoding ||
      this.missing ||
      this.pendingArtwork ||
      this.moving ||
      this.fading ||
      this.shaking ||
      this.field?.animated
    );
  }
  private refresh(
    r: RenderScene,
    assets: StageAssets,
    passes: Pass[],
    m: Manifest,
    scope: string,
    background: string | undefined,
    now: number,
    animated: boolean,
    dt: number,
  ) {
    const { image: getImage } = assets;
    const keys = Object.keys(r.sprites).filter((k) => k !== "__grp");
    const filter = r.filter?.toLowerCase() ?? "";
    const light = keys.length ? actorLight(m, background, r.tod) : "";
    // Opcode 172 changes a filename (0x4018c0), not the already uploaded
    // background. 1005 PC984 loads a new actor 15 ticks before the next
    // plate. 2316 PC667 holds the previous plate for another 10 ticks.
    const old = this.backgroundTone;
    if (!old || old.runner !== r.runnerId || old.stems !== r.bgStems || old.url !== background)
      this.backgroundTone = {
        runner: r.runnerId,
        stems: r.bgStems,
        url: background,
        name: filter,
        chroma: r.chroma,
      };
    const { name: plateFilter, chroma: plateChroma } = this.backgroundTone!;
    const key = JSON.stringify([
      scope,
      background,
      plateFilter,
      plateChroma,
      keys.length ? [filter, r.chroma] : "",
      light,
      r.sprites,
      r.positions,
      r.spriteStyle,
    ]);
    const newCamera = this.camera !== r.camera;
    const changed = key !== this.key || newCamera || this.presented?.runner !== r.runnerId;
    const skipped = this.skipped && this.skipped.cue === r.transition && this.skipped.key === plateKey(r);
    if (!skipped || !changed) this.skipped = undefined;
    // An image command and a later expression change can be consumed by
    // the same Runner step. The image command owns that transition.
    const cue = changed && this.transition !== r.transition ? r.transition : undefined;
    if (!changed) this.transition = r.transition;
    const pending = this.pendingCut;
    const sameCut =
      pending && pending.runner === r.runnerId && pending.key === key && pending.cue === r.transition;
    const at = sameCut ? pending.at : now;
    const duration =
      animated && !this.replacingOwner && !skipped ? Math.max(0, cue ? cue.frames * FRAME : r.bgFadeMs) : 0;
    this.pendingCut = undefined;
    this.decoding = undefined;
    const next = r.weather?.enabled ? r.weather : null;
    const field = next
      ? this.field?.matches(next, animated, scope)
        ? this.field
        : new WeatherField(next, animated, m, scope, this.weatherSeed)
      : undefined;
    const reset = field !== this.field;
    let split = !!(field?.behindActors && keys.length);
    const reuse =
      !changed && !this.moving && !split && !this.split && !reset && (!field || field.animated === animated);
    if (reuse && !this.missing) return;

    // Only an existing chapter preview can yield bandwidth to the intro.
    // A missing or stalled preview must never hold back the full plate.
    const compact =
      background &&
      animated &&
      m.savePreviews &&
      assets.chapterPreview &&
      m.losslessPlates?.includes(background)
        ? assets.chapterPreview(background)
        : undefined;
    const original = background && compact === undefined ? getImage(background) : undefined;
    // Keep the real scene's transitions, lighting and camera. Repaint in
    // place on decode, without starting the scene or its fade a second time.
    const preview =
      compact !== undefined
        ? compact
        : !original && background && m.savePreviews && m.losslessPlates?.includes(background)
          ? assets.interimPlate?.(background)
          : undefined;
    const bg = preview === null ? null : preview || original;
    const active = wipeProgress(now - at, duration, cue?.tick) < 1;
    const mask = active && cue?.frames ? maskName(cue.code) : null;
    const maskURL = mask && bgUrl(m, scope, mask);
    const pattern = maskURL ? getImage(maskURL) : undefined;
    const figures = arrangeActors(r, m, keys, getImage);
    // A missing backdrop is not a scripted clear. An actor, on the other
    // hand, must not hide a decoded background or the rest of the cast.
    if (background && !bg) this.waiting.add(background);
    if (maskURL && pattern === null) this.waiting.add(maskURL);
    for (const f of figures) if (f.url && !f.image) this.waiting.add(f.url);
    const prior = this.presented;
    const retained =
      prior && prior.runner === r.runnerId && prior.background === background ? prior.actors : undefined;
    if (this.waiting.size) {
      this.decoding = r;
      // Keep a same-room expression change intact during its authored fade.
      // A late replacement beyond the deadline paints in place. Never carry
      // another room's actors or a different save's cast into the new cut.
      const replacing = retained && figures.some((f) => f.url && !f.image && retained.has(f.name));
      if (
        (background && !bg) ||
        (maskURL && pattern === null) ||
        (!bg && !figures.some((f) => f.image || retained?.has(f.name))) ||
        (replacing && changed && active)
      ) {
        if (changed) this.pendingCut = { runner: r.runnerId, key, cue: r.transition, camera: r.camera, at };
        this.frameReady = false;
        return;
      }
    }
    this.skipped = undefined;
    const missing = [
      background && !original ? background + (preview?.generation ?? "") : "",
      ...figures.filter((f) => f.url && !f.image).map((f) => f.url),
    ].join("|");
    if (reuse && this.missing === missing) return;
    if (this.missing !== missing && original?.width) this.pendingArtwork = background;
    this.missing = missing;
    const visible = new Map<string, Texture>();
    for (const f of figures) {
      if (!f.image && f.url) f.image = retained?.get(f.name);
      if (f.image) visible.set(f.name, f.image);
    }
    this.replacingOwner = false;
    this.presented = { runner: r.runnerId, background, actors: visible };
    // A pan issued after a fixed hold starts on the existing plate. It must
    // not trigger the plate's previous fade a second time (2001/2024/2503).
    const cameraOnly = newCamera && !!this.camera && this.transition === r.transition && key === this.key;
    const previous = this.fading
      ? wipeProgress(
          now - this.started,
          this.duration,
          this.wipe?.kind === "mask" ? this.transition?.tick : undefined,
        )
      : 1;
    const interrupted = previous < 1;
    if (reset || !animated || !interrupted || !field?.behindActors) this.sharedRear = undefined;
    if (changed && !cameraOnly) {
      // Local weather belongs to the outgoing plate throughout the wipe.
      // Interrupted blends already have two occupied buffers, so freeze
      // their last composite instead of painting into the new foreground.
      // Rain uses the independent 0x1043 layer, outside the pair of
      // background buffers. It also ends with the transition.
      const departing = reset && animated && !interrupted && !this.field?.state.persistent;
      this.outgoingRain = departing && this.field?.state.kind === 0 ? this.field : undefined;
      this.outgoing = departing && !this.outgoingRain ? this.repaintWeather : undefined;
      // C on an existing actor sets retention (0x455496). The snow
      // renderer writes the same flake to both plates before advancing
      // its age (0x408c10..30, 0x408f15..26). Petals share the targets
      // on entry and removal, but not a plate swap (0x4094a8).
      this.sharedRear =
        !reset &&
        !interrupted &&
        !cue &&
        animated &&
        !skipped &&
        r.bgFadeMs > 0 &&
        field?.behindActors &&
        !field.state.persistent &&
        (split || this.split) &&
        (field.state.kind === 3 || !split || !this.split)
          ? this.repaintWeather
          : undefined;
    }
    if (this.sharedRear) split = true;
    if (reset && field) this.weatherSeed = (Math.imul(1664525, this.weatherSeed) + 1013904223) >>> 0;
    this.field = field;
    if (field) field.animated = animated;
    this.split = split;
    if (changed && !cameraOnly && interrupted) {
      // Interrupted transition: freeze the exact mixed frame in the old back
      // buffer. Opaque layers let us do this without a third full-size canvas.
      passes.push({ op: "freeze", mix: mix(previous, this.wipe) });
    } else if (changed && !cameraOnly) {
      passes.push({ op: "swap" });
    }

    if (changed && !cameraOnly) {
      this.key = key;
      this.pendingArtwork = original?.width ? background : undefined;
      this.started = at;
      this.transition = r.transition;
      this.duration = active ? duration : 0;

      this.wipe = !this.duration
        ? undefined
        : pattern?.width && cue
          ? { kind: "mask", mask: pattern, shader: cue.shader, reverse: !!(cue.code & 256) }
          : mask
            ? undefined
            : builtin(cue?.code, cue?.frames);
    }
    if (newCamera) this.camera = r.camera;
    if (!animated) this.cameraMs = Number.POSITIVE_INFINITY;
    const pose = sampleCamera(r.camera, this.cameraMs);
    this.moving = pose.moving;

    let backdrop: Paint | undefined;
    if (bg?.width) {
      const { x, y, w, h } = cameraRect(pose, preview ? WIDTH : bg.width, preview ? HEIGHT : bg.height);
      backdrop = {
        op: "image",
        tex: bg,
        dst: [x, y, w, h],
        alpha: 1,
        tone: { curve: plateFilter, chroma: plateChroma },
      };
    }
    const actors: Paint[] = [];
    for (const { image, center, alpha } of figures)
      if (image?.width)
        actors.push({
          op: "image",
          tex: image,
          dst: [center - image.width / 2, HEIGHT - image.height],
          alpha,
          tone: { curve: filter, chroma: r.chroma, actorLight: light },
        });
    const plate = { background: backdrop, actors, split, field };
    passes.push(platePass(plate, getImage, dt, "front"));
    this.repaintWeather = field ? plate : undefined;
  }

  advance(r: RenderScene, m: Manifest, assets: StageAssets, recover = false) {
    const { scope, animated, stageMs: now, runnerId } = r;
    const passes: Pass[] = [];
    if (this.owner !== runnerId) {
      if (r.firstRestore) {
        this.finishTransition();
        this.skipped = undefined;
        this.transition = undefined;
        this.split = false;
        this.moving = false;
        this.missing = "";
        this.key = "";
        this.pendingArtwork = undefined;
        this.presented = undefined;
        this.pendingCut = undefined;
        this.held = undefined;
        this.still = undefined;
        this.field = undefined;
        this.repaintWeather = undefined;
        this.camera = undefined;
        this.shake = undefined;
        this.shaking = undefined;
        this.lastTime = 0;
        this.replacingOwner = true;
        passes.push({ op: "clear" });
      }
      this.owner = runnerId;
    }
    if (recover) this.still = undefined;
    this.cameraMs = r.cameraMs;
    const getImage = assets.image;
    const dt = this.lastTime ? Math.max(0, Math.min(6, (now - this.lastTime) / FRAME)) : 0;
    // Match the stage clock's 100 ms cap even on 10–15 Hz devices. A camera
    // introduced by a pending cue follows the same clock as a visible one.
    const pending = this.pendingCut;
    const pan =
      this.camera === r.camera
        ? this.moving && this.lastTime > 0
        : pending?.runner === r.runnerId && pending.camera === r.camera && (r.camera.pan || r.camera.scale);
    if (pan && !r.camera.paused && !r.hidden && animated)
      this.cameraMs += Math.max(0, Math.min(now - this.lastTime, 250));
    this.lastTime = now;
    const names = [...(r.bg ? [r.bg] : []), ...(r.bgStems ?? [])];
    const urls = names.map((name) => bgUrl(m, scope, name)).filter((url): url is string => !!url);
    this.waiting.clear();
    this.frameReady = true;
    this.refresh(r, assets, passes, m, scope, urls[0], now, animated, animated ? dt : 0);
    const stack = prepareOverlays(m, scope, r.layers, getImage);
    this.hasLayers = stack.length > 0;
    this.loadingLayers = false;
    for (const item of stack)
      if (item.url && !item.image) {
        this.waiting.add(item.url);
        this.loadingLayers = true;
      }
    // In layer-only shots (1010_030), the lowest layer is the backdrop.
    // A transparent actor arriving first cannot replace it on its own.
    if (
      this.loadingLayers &&
      !urls.length &&
      !this.presented?.actors.size &&
      !stack.find((item) => item.url)?.image
    )
      this.frameReady = false;
    // A weather atlas is a foreground transfer even before the first
    // particle appears. Include it in a single retry with the current
    // plate and cast, without withholding a usable frame or the next cue.
    if (r.weather?.enabled)
      for (const name of weatherSheets(r.weather.kind)) {
        const url = bgUrl(m, scope, name);
        if (url && !getImage(url)) this.waiting.add(url);
      }
    // Message motion and the shake deadline belong to the script as well.
    let offset: [number, number] = [0, 0];
    this.messageOffset = [0, 0];
    if (r.shake !== this.shake) {
      this.shake = r.shake;
      this.shaking = this.shake
        ? {
            start: now,
            seed: (this.shakeSeed = (Math.imul(1664525, this.shakeSeed) + 1013904223) >>> 0),
          }
        : undefined;
    }
    if (this.shaking && this.shake) {
      const { start, seed } = this.shaking;
      const { type, direction, strength, frames, amount, flags } = this.shake;
      if (!animated || now - start >= frames * FRAME) this.shaking = undefined;
      else {
        const point = shakeOffset(type, direction, strength, frames, now - start, amount, flags, seed);
        if (flags !== 0) this.messageOffset = point;
        if (flags !== 256) offset = point;
      }
    }
    if (!this.frameReady) {
      // A slow transfer may still be holding the previous shot. Never
      // bring back the cast of a different save while waiting for it.

      if (r.firstRestore && urls[0]) {
        const tex = assets.restorePreview?.(urls[0]);
        if (tex) passes.push({ op: "preview", tex, light: r.light });
      } else if (recover && this.held?.runner === runnerId)
        passes.push({ op: "restoreHeld", light: this.held.light });
      this.still = undefined;
      return this.frame(r, passes, urls);
    }
    // A transfer may be retried for several seconds. Poll the cache without
    // repeatedly uploading an unchanged 1280×720 frame to the canvas.
    const light = r.light;
    this.held = { runner: runnerId, light };
    if (!animated) this.duration = 0;
    const alpha = wipeProgress(
      now - this.started,
      this.duration,
      this.wipe?.kind === "mask" ? this.transition?.tick : undefined,
    );
    if (!this.field && !this.moving && !this.shaking && alpha === 1 && !stack.some((item) => item.image)) {
      const tone = light.join(",");
      if (
        (this.waiting.size || this.missing) &&
        this.still &&
        this.still.plate === this.presented &&
        this.still.light === tone
      )
        return this.frame(r, passes, urls);
      this.still = { plate: this.presented, light: tone };
    } else this.still = undefined;

    this.fading = alpha < 1;
    if (this.fading) {
      if (this.outgoing) passes.push(platePass(this.outgoing, getImage, dt, "back"));
      if (this.sharedRear) passes.push(platePass(this.sharedRear, getImage, 0, "back", true));
    } else {
      this.wipe = undefined;
      this.sharedRear = undefined;
      this.outgoing = undefined;
      this.outgoingRain = undefined;
    }

    const items: Paint[] = [];
    passes.push({ op: "composite", mix: mix(alpha, this.wipe), offset, items });
    // A character can be a separate scene layer instead of a sprite
    // (1010_030). Only advance the field once, even with both passes.
    const field = this.field,
      ticks = animated ? dt : 0;
    const inStack = this.hasLayers && field && (field.state.kind === 3 || field.state.kind === 1);
    // 0x42527c / 0x4254dd: the last operand keeps a drawable on the
    // screen instead of attaching it to both scene targets. In the shipped
    // scripts this exactly matches z>=12.
    const foreground = stack.findIndex((item) => item.layer.z >= 12);
    const local = foreground < 0 ? stack : stack.slice(0, foreground);
    this.redrawLayers = drawOverlays(
      items,
      m,
      local,
      r.layerMs,
      animated,
      inStack
        ? {
            back: field.behindActors && !this.split ? () => field.behind(items, getImage, ticks) : undefined,
            front: () => field.above(items, getImage, ticks, field.behindActors),
          }
        : undefined,
    );
    this.outgoingRain?.above(items, getImage, dt, false);
    if (!inStack) field?.above(items, getImage, ticks, this.split);
    // 0x40d3a2..0x40d3c5 light the two scene plates. 0x424df2 skips
    // foreground tinting on this path. Applying FB after steam would
    // darken its own timed fade a second time (1010_030 and 3907).
    items.push({ op: "exposure", rgb: light });
    if (foreground >= 0) {
      const moving = drawOverlays(items, m, stack.slice(foreground), r.layerMs, animated);
      this.redrawLayers = this.redrawLayers || moving;
    }

    return this.frame(r, passes, urls);
  }
  private frame(r: RenderScene, passes: Pass[], backgroundIds: string[]) {
    const { frameReady, loadingPlate, loadingLayers, hasLayers, needsRedraw, fading, messageOffset } = this;
    const plan: RenderFrame = {
      frameId: ++this.frameId,
      runnerId: r.runnerId,
      passes,
      backgroundIds,
      waiting: [...this.waiting],
      frameReady,
      loadingPlate,
      loadingLayers,
      hasLayers,
      needsRedraw,
      fading,
      messageOffset,
      artworkCandidate:
        frameReady && !r.hidden && (!fading || r.stageMs > this.started) ? this.pendingArtwork : undefined,
    };
    return { plan, cameraMs: this.cameraMs };
  }
  accept(plan: RenderFrame, receipt: Presented) {
    if (
      receipt.accepted &&
      receipt.frameId === this.frameId &&
      plan.frameId === this.frameId &&
      plan.artworkCandidate === this.pendingArtwork
    ) {
      this.pendingArtwork = undefined;
      return plan.artworkCandidate;
    }
  }
}
