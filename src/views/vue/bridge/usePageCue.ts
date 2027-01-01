import { mediaUrl } from "./media";
import { inject, shallowRef, watch, type InjectionKey } from "vue";
import type { Manifest } from "../../../engine/data/manifest";
import type { ReadingProps } from "../../../engine/vm/play";
import { pageCue } from "../../../engine/render/pageCue";
import { VmClock, presentationPollMs } from "../../../engine/core/native";
import { watchCoverage } from "../../../platforms/web/host/coverage";

export const cueKey: InjectionKey<Manifest> = Symbol("cue");

export function usePageCue(props: ReadingProps) {
  const manifest = inject(cueKey, null);
  const cue = shallowRef<HTMLElement | null>(null);
  let clock = new VmClock(),
    tick = 0;
  let anchor: ReturnType<typeof place>;
  // Cache the laid-out pen. Each atlas cell has its own hotspot.
  function place(panel: HTMLElement) {
    const run = panel.querySelector(".dialogue-body > div > span:last-child");
    const pen = Array.from(run?.getClientRects() ?? []).at(-1);
    if (!pen) return;
    const box = panel.getBoundingClientRect();
    const scale = Math.min(1.5, Math.max(0.7, parseFloat(getComputedStyle(panel).fontSize) / 26));
    const right =
      panel.closest("[data-enlarged]") && !props.line?.novel
        ? panel.querySelector(".dialogue-body")!.getBoundingClientRect().right
        : pen.right;
    const originX = right - box.left + 17 * scale;
    const originY = (pen.top + pen.bottom) / 2 - box.top;
    return { originX, originY, scale, width: box.width, height: box.height };
  }
  function advanceCue(ms: number) {
    const el = cue.value,
      line = props.line;
    if (!el || !line || !manifest || !anchor) return;
    const n = clock.advance(ms, presentationPollMs);
    if (!n) return;
    tick += n;
    const p = pageCue(manifest.animations, !line.inlineWait, tick);
    if (!p) return;
    if (el.dataset.page !== p.name) {
      el.dataset.page = p.name;
      el.style.backgroundImage =
        'url("' + new URL(mediaUrl("assets/bgs/root/" + p.name + ".png"), document.baseURI).href + '")';
    }
    const { originX, originY, scale, width, height } = anchor;
    const x = originX + p.dx * scale,
      y = originY + p.dy * scale;
    const fits = x >= 0 && x + p.width * scale <= width && y >= 0 && y + p.height * scale <= height;
    Object.assign(el.style, {
      width: p.width + "px",
      height: p.height + "px",
      backgroundPosition: -p.x + "px " + -p.y + "px",
      opacity: String(p.alpha / 255),
      left: fits ? "0" : "",
      top: fits ? "0" : "",
      right: fits ? "auto" : "",
      bottom: fits ? "auto" : "",
      transformOrigin: "top left",
      transform: fits ? `translate(${x}px,${y}px) scale(${scale})` : "",
    });
  }
  watch(
    [
      cue,
      () => props.line,
      () => props.blocked,
      () => props.hidden,
      () => props.animated,
      () => props.interruptible,
      () => props.choices.length,
    ],
    (_, __, cleanup) => {
      if (!manifest) return;
      const el = cue.value,
        panel = el?.parentElement;
      const body = panel?.querySelector(".dialogue-body");
      const stage = panel?.closest(".stage");
      if (
        !el ||
        !body ||
        !panel ||
        !stage ||
        !props.line ||
        props.blocked ||
        props.hidden ||
        props.interruptible ||
        !props.animated ||
        props.choices.length ||
        !pageCue(manifest.animations, !props.line.inlineWait, 0)
      )
        return;
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      let timer = 0,
        covered = true,
        last = 0,
        until = 0;
      function stop() {
        clearTimeout(timer);
        timer = 0;
        anchor = undefined;
        el?.removeAttribute("style");
        el?.removeAttribute("data-page");
      }
      function step() {
        const now = performance.now();
        advanceCue(Math.min(100, now - last));
        last = now;
        timer = now < until ? window.setTimeout(step, 44) : 0;
      }
      const sync = () => {
        stop();
        if (
          covered ||
          motion.matches ||
          !stage.matches("[data-layout=desktop]") ||
          !panel.matches(".revealed:not(.has-more)")
        )
          return;
        anchor = place(panel);
        if (!anchor) return;
        clock = new VmClock();
        tick = 0;
        last = performance.now();
        until = last + 30000;
        timer = window.setTimeout(step, 44);
      };
      const unwatch = watchCoverage((value) => {
        covered = value;
        sync();
      });
      const resize = new ResizeObserver(sync);
      resize.observe(body);
      const observer = new MutationObserver(sync);
      observer.observe(panel, { attributeFilter: ["class"] });
      observer.observe(stage, { attributeFilter: ["data-layout"] });
      body.addEventListener("scroll", sync);
      motion.addEventListener("change", sync);
      cleanup(() => {
        unwatch();
        resize.disconnect();
        observer.disconnect();
        body.removeEventListener("scroll", sync);
        motion.removeEventListener("change", sync);
        stop();
      });
    },
    { flush: "post" },
  );
  return { cue, advanceCue };
}
