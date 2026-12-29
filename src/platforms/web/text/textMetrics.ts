import type { TextMetricsPort, Glyph } from "../../../engine/ports/text";
import type { ReaderLine } from "../../../engine/core/session";
import { segmentRuns, revealRun } from "../../../engine/reading/runs";
// Both halves stay in layout so the final line breaks are stable.
function revealText(host: HTMLElement, text: string) {
  const visible = document.createTextNode("");
  const tail = document.createElement("span");
  tail.className = "pending-text";
  host.append(visible, tail);
  let previous = -1;
  return (length: number) => {
    if (length === previous) return;
    previous = length;
    visible.data = text.slice(0, length);
    tail.textContent = text.slice(length);
  };
}

// Keep final line breaks during the reveal. DOM ownership is limited to a
// single empty div, with text nodes only, even for imported scripts.
export function prepareText(host: HTMLDivElement, line: ReaderLine) {
  const fragment = document.createDocumentFragment();
  const updates: ((length: number) => void)[] = [];
  for (const run of segmentRuns(line)) {
    const { start, em, reading, base } = run;
    const span = document.createElement("span");
    if (line.novel) span.dataset.start = String(start);
    if (start === line.start) span.classList.add("current-fragment");
    if (em) span.style.fontSize = em + "em";
    const node = reading ? document.createElement("ruby") : span;
    const show = revealText(node, base);
    let rt: ReturnType<typeof revealText> | undefined;
    if (reading) {
      const tag = document.createElement("rt");
      rt = revealText(tag, reading);
      node.append(tag);
      span.append(node);
    }
    updates.push((n) => {
      const visible = revealRun(run, n);
      show(visible.base);
      rt?.(visible.reading);
    });
    fragment.append(span);
  }
  host.replaceChildren(fragment);
  return (length: number) => updates.forEach((update) => update(length));
}

// The pixel offset is meaningless once a paragraph wraps to a different
// width. Remember the first fully visible glyph after paging or dragging.
function visibleGlyph(el: HTMLElement) {
  const view = el.getBoundingClientRect();
  const range = document.createRange();
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue || node.parentElement?.closest(".pending-text,rt")) continue;
    range.selectNodeContents(node);
    const row = Array.from(range.getClientRects()).find(
      (r) => r.width > 0 && r.top >= view.top - 1 && r.bottom <= view.bottom + 1,
    );
    if (!row) continue;
    let lo = 0,
      hi = node.nodeValue.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      range.setStart(node, mid);
      range.setEnd(node, mid + 1);
      if (range.getBoundingClientRect().top < row.top - 0.5) lo = mid + 1;
      else hi = mid;
    }
    const start = node.parentElement?.closest<HTMLElement>("[data-start]")?.dataset.start;
    return {
      node,
      offset: lo,
      glyph: { offset: Number(start ?? 0) + lo, top: row.top - view.top, bottom: row.bottom - view.top },
    };
  }
}

// Offsets address the original line, including earlier paragraphs and ruby
// notation. DOM textContent alone omits the parentheses around ruby readings.
function savedGlyph(host: HTMLElement, index: number) {
  for (let span = host.lastElementChild; span; span = span.previousElementSibling) {
    const start = Number((span as HTMLElement).dataset.start);
    if (start > index) continue;
    const node = span.querySelector("ruby")?.firstChild ?? span.firstChild;
    if (!node?.nodeValue) return;
    return { node, offset: Math.min(index - start, node.nodeValue.length - 1), inset: 0 };
  }
}

export function textMetrics(
  el: HTMLElement,
  panel: HTMLElement,
  host: HTMLElement,
  cue: () => void,
): TextMetricsPort {
  let remembered: ReturnType<typeof visibleGlyph>;
  return {
    measure(key, request, offset) {
      const fragments: { top: number; bottom: number }[] = [];
      const extent = {
        key,
        panelHeight: panel.getBoundingClientRect().height,
        height: el.clientHeight,
        width: el.clientWidth,
        scrollHeight: el.scrollHeight,
        scrollTop: el.scrollTop,
        fragments,
      };
      if (request === "extent") return { ...extent, lineHeight: parseFloat(getComputedStyle(el).lineHeight) };
      const view = el.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(el).lineHeight);
      let firstVisible: Glyph | undefined, anchor: Glyph | undefined;
      if (request === "page") {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement?.closest("rt")) continue;
          range.selectNodeContents(node);
          for (const r of range.getClientRects())
            if (r.width) fragments.push({ top: r.top - view.top, bottom: r.bottom - view.top });
        }
      } else if (request === "bookmark") {
        remembered = visibleGlyph(el);
        firstVisible = remembered?.glyph;
      } else if (offset !== undefined) {
        const saved = remembered?.glyph.offset === offset ? remembered : savedGlyph(host, offset);
        if (saved) {
          const range = document.createRange();
          range.setStart(saved.node, saved.offset);
          range.setEnd(saved.node, saved.offset + 1);
          const rect = range.getBoundingClientRect();
          anchor = { offset, top: rect.top - view.top, bottom: rect.bottom - view.top };
        }
      }
      const current = host.querySelector(".current-fragment")?.getClientRects()[0];
      return {
        ...extent,
        lineHeight,
        viewportHeight: view.height,
        firstVisible,
        anchor,
        currentFragmentTop: current && current.top - view.top,
      };
    },
    scroll(_, top) {
      el.scrollTop = top;
      cue();
      return el.scrollTop;
    },
  };
}
