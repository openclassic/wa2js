import { inject, shallowRef, watch, onMounted, onUnmounted, computed, type InjectionKey } from "vue";
import { ReadingState } from "../../../engine/reading/readingState";
import { textMetrics, prepareText } from "../../../platforms/web/text/textMetrics";
import { bindReadingGestures } from "../../../platforms/web/input/gestures";
import { extraChapter } from "../../../engine/core/extras";
import type { ReadingProps } from "../../../engine/vm/play";
export { moveChoice } from "../../../platforms/web/input/gestures";
export const readingKey: InjectionKey<ReadingState> = Symbol("reading");
export function useReadingLayout(props: ReadingProps) {
  const owner = inject(readingKey, null);
  const reading = owner ?? new ReadingState(0, (index) => focusChoice(index));
  const surface = shallowRef<HTMLDivElement | null>(null);
  const group = shallowRef<HTMLDivElement | null>(null);
  const panel = shallowRef<HTMLElement | null>(null);
  const body = shallowRef<HTMLDivElement | null>(null);
  const textHost = shallowRef<HTMLDivElement | null>(null);
  let renderText: (length: number) => void = () => {};
  let progress = -1;
  const chapter = computed(() => (props.line?.novel ? extraChapter(props.line.scene) : null));
  const options = computed(() =>
    props.rows.map((row) => ({ ...row, index: props.choices.indexOf(row.choice) })),
  );
  let unbind: (() => void) | undefined;
  onMounted(() => {
    unbind = bindReadingGestures(surface.value!, () => body.value, props);
  });
  onUnmounted(() => unbind?.());
  // A prompt can open with two disabled rows before its only valid answer.
  // Keep the current answer in view on entry and reflow, without stealing
  // focus or moving a list the player has deliberately scrolled.
  watch(
    [group, () => props.rows, () => props.choices],
    (_, __, cleanup) => {
      const list = group.value;
      if (!list) return;
      const edges = () => {
        list.toggleAttribute("data-above", list.scrollTop > 1);
        list.toggleAttribute("data-below", list.scrollHeight - list.clientHeight - list.scrollTop > 1);
      };
      const position = () => {
        const row = list.querySelector<HTMLButtonElement>('button[data-highlighted="true"]');
        if (row) {
          const first = row.offsetTop - 5;
          const last = row.offsetTop + row.offsetHeight + 5 - list.clientHeight;
          if (first < list.scrollTop || last > list.scrollTop)
            list.scrollTop = Math.min(first, Math.max(last, list.scrollTop));
        }
        edges();
      };
      position();
      const observer = new ResizeObserver(position);
      observer.observe(list);
      for (const row of list.children) observer.observe(row);
      list.addEventListener("scroll", edges);
      cleanup(() => {
        list.removeEventListener("scroll", edges);
        observer.disconnect();
      });
    },
    { flush: "post" },
  );

  function hasMore() {
    return reading.hasMore();
  }
  function updateCue() {
    panel.value?.classList.toggle("has-more", hasMore());
    const el = body.value;
    panel.value?.classList.toggle("scrollable", !!el && el.scrollHeight > el.clientHeight);
  }

  function reveal(length: number) {
    const { line } = props;
    if (!line || length === progress) return;
    progress = length;
    reading.reveal(length);
    renderText(length);
    panel.value?.classList.toggle("revealed", length >= line.textLen);
  }

  watch(
    [() => props.line, textHost],
    ([line], _, cleanup) => {
      progress = -1;
      if (!owner) reading.begin(line);
      if (!line) return panel.value?.classList.remove("revealed");
      if (!body.value || !panel.value || !textHost.value) return;
      renderText = prepareText(textHost.value, line);
      body.value.scrollTop = 0;
      const resume = line.novel ? line.readOffset : undefined;
      reveal(resume === undefined ? line.start : line.textLen);

      const el = body.value;
      reading.onOffset = (offset) => props.onReadOffset?.(line, offset);
      const detach = reading.attach(textMetrics(el, panel.value, textHost.value, updateCue));
      updateCue();
      let timer: number | undefined;
      const publish = () => {
        window.clearTimeout(timer);
        reading.publish();
      };
      const remember = () => {
        if (reading.remember()) {
          window.clearTimeout(timer);
          timer = window.setTimeout(publish, 150);
        }
      };
      const layout = () => {
        reading.invalidate();
        reading.layout();
        updateCue();
      };
      el.addEventListener("scroll", remember);
      el.addEventListener("scrollend", publish);
      const observer = new ResizeObserver(layout);
      observer.observe(body.value);
      if (body.value.firstElementChild) observer.observe(body.value.firstElementChild);
      cleanup(() => {
        el.removeEventListener("scroll", remember);
        el.removeEventListener("scrollend", publish);
        window.clearTimeout(timer);
        detach();
        reading.onOffset = undefined;
        observer.disconnect();
      });
    },
    { flush: "post" },
  );

  function focusChoice(index: number) {
    group.value?.querySelectorAll<HTMLButtonElement>("button:enabled")[index]?.focus();
  }
  return {
    surface,
    group,
    panel,
    body,
    textHost,
    chapter,
    options,
    updateCue,
    exposed: {
      reveal,
      hasMore,
      focusChoice,
      readOffset: () => reading.readOffset(),
      page: () => reading.page(),
      previousPage: () => reading.previousPage(),
      fading: () => !!group.value?.getAnimations().length,
      rects() {
        // Preserve the virtual 1280x720 coordinate contract for game probes.
        const s = Math.min(innerWidth / 1280, innerHeight / 720);
        return Array.from(group.value?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? [], (b) => {
          const r = b.getBoundingClientRect();
          return [
            (r.left - innerWidth / 2) / s + 640,
            (r.top - innerHeight / 2) / s + 360,
            r.width / s,
            r.height / s,
          ];
        });
      },
    },
  };
}
