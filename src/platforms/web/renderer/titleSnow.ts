import { TitleSnow } from "../../../engine/render/titleSnow.ts";
import { bgUrl, getImage, loadManifest } from "../assets/manifest.ts";
import { lookup } from "./textures.ts";
import { paintItems } from "./drawOverlays.ts";
export function mountSnow(ctx: CanvasRenderingContext2D) {
  // Both native profiles simulate at 60 Hz. Browsers don't report the
  // 1700 MHz cutoff, so use the lighter profile on touch / small CPUs.
  const light = matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4;
  const snow = new TitleSnow(light, Math.random() * 2 ** 32);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let disposed = false,
    frame = 0,
    retry = 0;
  let detach = () => {};

  // The app already loaded the manifest before mounting the title.
  void loadManifest()
    .then((m) => {
      if (disposed) return;
      const url = bgUrl(m, "root", "weather");
      if (!url) return;
      const draw = (now: number) => {
        frame = 0;
        const items = snow.sample(now, m, lookup);
        if (items) {
          ctx.clearRect(0, 0, 1280, 720);
          paintItems(ctx, items);
        }
        if (!motion.matches) frame = requestAnimationFrame(draw);
      };
      let covered = !!document.querySelector(".overlay,dialog[open]");
      const sync = () => {
        cancelAnimationFrame(frame);
        clearTimeout(retry);
        snow.resume();
        if (document.hidden || covered) return;
        const image = getImage(url);
        if (image) draw(performance.now());
        else if (image === null) retry = window.setTimeout(sync, 100);
      };
      // Observe only changes that can open or close a modal. No polling
      // while a title movie, gallery or save dialog is covering the field.
      const observer = new MutationObserver(() => {
        const blocked = !!document.querySelector(".overlay,dialog[open]");
        if (blocked === covered) return;
        covered = blocked;
        sync();
      });
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributeFilter: ["open"],
      });
      motion.addEventListener("change", sync);
      document.addEventListener("visibilitychange", sync);
      window.addEventListener("online", sync);
      detach = () => {
        observer.disconnect();
        motion.removeEventListener("change", sync);
        document.removeEventListener("visibilitychange", sync);
        window.removeEventListener("online", sync);
      };
      sync();
    })
    .catch(() => {}); // Decorative snow never blocks the title.

  return () => {
    disposed = true;
    detach();
    cancelAnimationFrame(frame);
    clearTimeout(retry);
  };
}
