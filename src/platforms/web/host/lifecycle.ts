import { nextPresentation } from "../../../engine/render/cadence";
import { watchCoverage } from "./coverage";
import type { PlayController } from "../../../engine/app/playController";
import { bindController } from "../input/controller";
import { bindGameKeys } from "../input/bindings";
import { audio } from "../audio/audio";
import { clearLoads } from "../assets/loadStatus";
import { diagnostics, type ReadingSurface } from "./diagnostics";
export function lifecycle(
  play: PlayController,
  canvas: HTMLCanvasElement,
  reading: () => ReadingSurface | null,
  motion: MediaQueryList | undefined,
  fullscreen: (value: boolean) => void,
  startIdx?: number,
) {
  const { session, dispatch } = play;
  const unbind = bindGameKeys(session, dispatch);
  const release = bindController(session, dispatch);
  const debug = diagnostics(session, reading, startIdx);
  let parked = false;
  const visibility = () => {
    play.visibility(parked || document.hidden);
    wake();
  };
  const hide = () => {
    parked = true;
    play.pageHide();
  };
  const show = () => {
    parked = false;
    visibility();
  };
  const changed = () => dispatch({ type: "reducedMotion", enabled: !!motion?.matches });
  const onFs = () => {
    fullscreen(!!document.fullscreenElement);
    wake();
  };
  let raf = 0,
    next = 0,
    covered = true,
    running = false,
    disposed = false;
  let timer = 0;
  const paused = () => disposed || covered || parked || document.hidden || session.panel;
  function wake() {
    const countdown = !!timer && session.auto;
    clearTimeout(timer);
    timer = 0;
    if (paused()) {
      cancelAnimationFrame(raf);
      raf = next = 0;
    } else if (!raf && !running) {
      // Never charge time spent reading or in a dialog to the next line.
      if (!next && !countdown) play.resumeClock();
      raf = requestAnimationFrame(tick);
    }
  }
  function tick(now: number) {
    raf = 0;
    if (paused()) return;
    const deadline = nextPresentation(now, next);
    if (deadline !== undefined) {
      next = deadline;
      running = true;
      play.frame(now);
      running = false;
    }
    const delay = paused() ? Infinity : reading()?.plateActive() ? 0 : play.nextFrameMs;
    if (!delay) raf = requestAnimationFrame(tick);
    else {
      next = 0;
      if (Number.isFinite(delay)) timer = window.setTimeout(wake, delay);
    }
  }
  // A session change inside tick may mount a fresh window plate after Vue flushes.
  const unsubscribe = play.binding.subscribe(() => {
    if (running) queueMicrotask(wake);
    else wake();
  });
  const offAudio = audio.onPlaybackChange(() => {
    if (session.auto || session.wait || session.runner?.pacing) wake();
  });
  const uncover = watchCoverage((value) => {
    covered = value;
    wake();
  });
  const restored = () => {
    play.restored();
    wake();
  };
  const events = new AbortController();
  for (const key of ["pointerdown", "keydown", "resize", "online"])
    window.addEventListener(key, wake, { capture: true, signal: events.signal });
  canvas.addEventListener("contextrestored", restored);
  motion?.addEventListener("change", changed);
  document.addEventListener("fullscreenchange", onFs);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  if (!audio.ensure()) play.toast("当前浏览器不支持 Web Audio，剧情将静音播放");
  void play.start();
  visibility();
  return {
    wake,
    frame: debug.frame,
    dispose() {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      offAudio();
      disposed = true;
      unsubscribe();
      uncover();
      events.abort();
      release();
      unbind();
      debug.dispose();
      canvas.removeEventListener("contextrestored", restored);
      motion?.removeEventListener("change", changed);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      clearLoads();
    },
  };
}
