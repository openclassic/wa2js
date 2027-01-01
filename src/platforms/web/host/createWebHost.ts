import type { PlayController, PlayHost, HostPorts, HostEvent } from "../../../engine";
import { loadManifest } from "../assets/manifest";
import { selectMovieVariants } from "../video/hls";
import { installHostBridge } from "../storage/hostBridge";
import { onChange, onExternal } from "../storage";
import { PROFILE_REVISION } from "../runtime";
import { readerScene, legacyScene } from "../input/browserBack";
import { watchPreload, permitsPreload } from "../assets/network";

import { createPlayController, type PlayStart } from "../../../engine/app/playController";
import type { PlayStage } from "../../../engine/app/frameLoop";
import { audio } from "../audio/audio";
import { persistence } from "../runtime";
import { setReaderScene } from "../input/browserBack";
import { beginLoad } from "../assets/loadStatus";
import { preloadPort } from "../assets/preload";
import { SceneLibrary } from "../assets/scenes";
import { FrameImages } from "../renderer/imageCache";
import { RestorePreview, rememberQuickScenery } from "../quickScenery";
import { CanvasRenderer, ImageProgress } from "../renderer/canvasStage";
import { lookup, interim } from "../renderer/textures";
import { InterludeLayer } from "../renderer/interlude";
import { CalendarLayer } from "../renderer/calendarLayer";
import { lifecycle } from "./lifecycle";
import type { ReadingSurface } from "./diagnostics";
const W = 1280;
const H = 720;
/** render the canvas at device pixel ratio (capped) for crisp hi-DPI text */
export const DPR = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;

export interface PlayProps extends PlayStart {
  prepared?: SceneLibrary;
  startIdx?: number;
  onExit(): void;
  onSettings(): void;
}
export interface Surface {
  canvas: () => HTMLCanvasElement | null;
  reading: () => ReadingSurface | null;
  fullscreen: (value: boolean) => void;
  sample: () => void;
}
function webStage(props: PlayStart & { prepared?: SceneLibrary }, exit: () => void) {
  let surface: Surface;
  const { manifest } = props;
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const images = new FrameImages();
  const loads = new ImageProgress();
  let renderer: CanvasRenderer | undefined, events: ReturnType<typeof lifecycle> | undefined;
  let blurFrame = 0;
  const stage: PlayStage = {
    assets: { image: lookup, interimPlate: interim },
    get recover() {
      return renderer?.recover;
    },
    retain: (ids) => images.discardExcept(ids),
    preview(scene, name) {
      const preview = new RestorePreview();
      return (id) =>
        preview.resolve(
          manifest,
          scene,
          name,
          id,
          preloadPort.permitsPreload() || preloadPort.permitsConstrainedPreload(),
        );
    },
    card(step, scope) {
      if (step.calendar) return images.include(() => new CalendarLayer(step.calendar!));
      if (step.card !== undefined)
        return images.include(() => new InterludeLayer(step.card!, manifest, scope));
    },
    draw(paint) {
      const ctx = surface.canvas()?.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
      ctx.save();
      try {
        renderer ??= new CanvasRenderer(() => events?.wake());
        renderer.bind(ctx, manifest);
        images.draw(paint);
      } finally {
        ctx.restore();
      }
    },
    present(plan) {
      loads.trackImages(plan.runnerId, plan.waiting);
      return renderer!.present(plan);
    },
    capture: (id) => renderer!.capture(id),
    dispose() {
      images.discardExcept();
      loads.finishLoad();
      renderer?.dispose();
    },
    output(reveal, delta) {
      if (reveal >= 0) surface.reading()?.reveal(reveal);
      if (delta) surface.reading()?.tickPlate(delta);
    },
    presented(plan, scope) {
      const cv = surface.canvas()!;
      const [dx, dy] = plan.messageOffset;
      const parent = cv.parentElement!;
      if (dx || dy) {
        // The canvas uses object-fit:contain. The reading layer also covers
        // the letterbox, so its own width is not the coordinate scale.
        const scale = Math.min(cv.clientWidth / W, cv.clientHeight / H);
        parent.style.setProperty("--shake-offset", dx * scale + "px " + dy * scale + "px");
      } else if (parent.style.getPropertyValue("--shake-offset")) {
        parent.style.removeProperty("--shake-offset");
      }

      surface.sample();
      events?.frame(plan, scope);
    },
  };
  const seed = () => Math.floor(Math.random() * 2 ** 32);
  const ports: PlayHost<AbortSignal> = {
    stage,
    db: persistence,
    audio,
    library: props.prepared ?? new SceneLibrary(manifest),
    preload: preloadPort,
    seeds: [seed(), seed()],
    now: () => new Date().toISOString(),
    returnSites: __RETURN_SITES__,
    reduced: motion?.matches,
    location: setReaderScene,
    scenery: (point) => rememberQuickScenery(manifest, point),
    loading: (id) => beginLoad("script", id),
    modal: () => !!document.querySelector(".controls-guide[open],.options[open]"),
    offline: () => !navigator.onLine,
    failed: (id, error) => console.warn("Scene load failed", id, error),
    scene(id) {
      document.title = `${id < "2001" ? "IC 章" : id < "3001" ? "CC 章" : id < "5000" ? "Coda 章" : "追加小说"} · WHITE ALBUM 2 ～closing chapter～`;
    },
    exit,
    focusChoice: (index) => surface.reading()?.focusChoice(index),
    closeMenu() {
      cancelAnimationFrame(blurFrame);
      blurFrame = requestAnimationFrame(() => {
        // Space should advance rather than activate the old menu button.
        const el = document.activeElement;
        if (el instanceof HTMLButtonElement && !el.closest(".overlay, dialog")) el.blur();
      });
    },
  };
  function connect(play: PlayController, target: Surface, startIdx?: number) {
    surface = target;
    return {
      binding: play.binding,
      reading: play.reading,

      attachVideo: play.attachVideo,
      finishVideo: play.finishVideo,
      mount() {
        events = lifecycle(play, surface.canvas()!, surface.reading, motion, surface.fullscreen, startIdx);
      },
      dispose() {
        cancelAnimationFrame(blurFrame);
        events?.dispose();
        play.dispose();
      },
      reload() {
        setReaderScene(null);
        location.reload();
      },
    };
  }

  return { ports, connect };
}
export function createWebPlay(props: PlayProps, surface: Surface) {
  const stage = webStage(props, props.onExit);
  return stage.connect(createPlayController(props, stage.ports), surface, props.startIdx);
}
export function createWebHost() {
  let library: SceneLibrary | undefined;
  let stage: ReturnType<typeof webStage>;
  let current: PlayController | undefined;
  function listen(send: (e: HostEvent) => void) {
    const events = new AbortController();
    const { signal } = events;
    const cancel = watchPreload(() => library?.cancelPending());
    const change = onChange((detail) => send({ type: detail?.kind === "import" ? "import" : "refresh" }));
    const external = onExternal((e) =>
      send({ type: e.key === PROFILE_REVISION || e.key === null ? "import" : "refresh" }),
    );
    let parked = false;
    const visible = () => {
      if (!current) send({ type: "hidden", hidden: parked || document.hidden });
    };
    window.addEventListener(
      "pagehide",
      () => {
        parked = true;
        visible();
      },
      { signal },
    );
    window.addEventListener(
      "pageshow",
      () => {
        parked = false;
        visible();
      },
      { signal },
    );
    document.addEventListener("visibilitychange", visible, { signal });
    for (const key of ["pointerup", "click", "keydown"])
      document.addEventListener(
        key,
        () => {
          if (!parked && !document.hidden) send({ type: "unlock" });
        },
        { signal, capture: true },
      );
    function navigate(e: Event) {
      const scene = e.type === "hashchange" ? legacyScene() : (e as CustomEvent).detail;
      if (scene === null || typeof scene === "string") send({ type: "navigate", scene });
    }
    window.addEventListener("hashchange", navigate, { signal });
    window.addEventListener("wa2-traverse", navigate, { signal });
    window.addEventListener("online", () => send({ type: "online" }), { signal });
    return () => {
      events.abort();
      cancel();
      change();
      external();
      library?.cancelPending();
    };
  }
  return {
    db: persistence,
    audio,
    loadManifest,
    listen,
    location: setReaderScene,
    coarse: window.matchMedia("(pointer: coarse)").matches,
    navigation() {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      return legacyScene() ?? (nav?.type === "reload" || nav?.type === "back_forward" ? readerScene() : null);
    },
    ready(m) {
      selectMovieVariants(m.movies, document.createElement("video"));
      installHostBridge(m);
    },
    prepare(m, id) {
      if (permitsPreload()) (library ??= new SceneLibrary(m)).prepare(id);
    },
    play(start, exit) {
      stage = webStage({ ...start, prepared: start.replay ? undefined : library }, exit);
      if (!start.replay) library = undefined;
      return stage.ports;
    },
    attach(play) {
      current = play;
    },
    surface(props, target) {
      if (!current || current.binding.read().playId !== props.playId) throw new Error("Expired play surface");
      const owner = current;
      const binding = stage.connect(owner, target, props.startIdx);
      return {
        ...binding,
        dispose() {
          if (current === owner) current = undefined;
          binding.dispose();
        },
      };
    },
  } satisfies HostPorts<AbortSignal> & { surface: typeof createWebPlay };
}
