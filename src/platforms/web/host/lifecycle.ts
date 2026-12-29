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
  const visibility = () => play.visibility(parked || document.hidden);
  const hide = () => {
    parked = true;
    play.pageHide();
  };
  const show = () => {
    parked = false;
    visibility();
  };
  const changed = () => dispatch({ type: "reducedMotion", enabled: !!motion?.matches });
  const onFs = () => fullscreen(!!document.fullscreenElement);
  const tick = (now: number) => {
    play.frame(now, !!document.querySelector(".overlay,dialog[open],.topbar:focus-within"));
    raf = requestAnimationFrame(tick);
  };
  let raf = requestAnimationFrame(tick);
  canvas.addEventListener("contextrestored", play.restored);
  motion?.addEventListener("change", changed);
  document.addEventListener("fullscreenchange", onFs);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  if (!audio.ensure()) play.toast("当前浏览器不支持 Web Audio，剧情将静音播放");
  void play.start();
  visibility();
  return {
    frame: debug.frame,
    dispose() {
      cancelAnimationFrame(raf);
      release();
      unbind();
      debug.dispose();
      canvas.removeEventListener("contextrestored", play.restored);
      motion?.removeEventListener("change", changed);
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", show);
      clearLoads();
    },
  };
}
