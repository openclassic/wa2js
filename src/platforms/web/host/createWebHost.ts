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
export function createWebHost(
  props: PlayProps,
  surface: {
    canvas: () => HTMLCanvasElement | null;
    reading: () => ReadingSurface | null;
    fullscreen: (value: boolean) => void;
    sample: () => void;
  },
) {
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
        renderer ??= new CanvasRenderer();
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
      if (delta) surface.reading()?.tickWindow(delta);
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
  const play = createPlayController(props, {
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
    exit: props.onExit,
    focusChoice: (index) => surface.reading()?.focusChoice(index),
    closeMenu() {
      cancelAnimationFrame(blurFrame);
      blurFrame = requestAnimationFrame(() => {
        // Space should advance rather than activate the old menu button.
        const el = document.activeElement;
        if (el instanceof HTMLButtonElement && !el.closest(".overlay, dialog")) el.blur();
      });
    },
  });
  return {
    binding: play.binding,
    reading: play.reading,
    settings: play.settings,
    attachVideo: play.attachVideo,
    finishVideo: play.finishVideo,
    mount() {
      events = lifecycle(
        play,
        surface.canvas()!,
        surface.reading,
        motion,
        surface.fullscreen,
        props.startIdx,
      );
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
