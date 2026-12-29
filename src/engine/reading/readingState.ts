import type { LayoutKey, Measure, TextMetricsPort } from "../ports/text.ts";
import type { ReaderLine } from "../core/session.ts";
import { pageStep } from "./pagination.ts";

type Passage = Pick<ReaderLine, "novel" | "start" | "textLen" | "readOffset">;
const more = (m: Measure) => m.scrollHeight - m.height - m.scrollTop > 1;

export class ReadingState {
  private current: LayoutKey;
  get key() {
    return this.current;
  }
  private port?: TextMetricsPort;
  private line?: Passage;
  private pending?: 1 | -1;
  private last?: Measure;
  private top = 0;
  private offset?: number;
  private published?: number;
  private glyph?: { offset: number; inset: number };
  private progress = -1;
  private focus: (index: number) => void;
  constructor(playId: number, focus: (index: number) => void = () => {}) {
    this.current = { playId, lineId: 0, revision: 0 };
    this.focus = focus;
  }
  focusChoice(index: number) {
    this.focus(index);
  }
  begin(line: Passage | null) {
    this.current = { ...this.key, lineId: this.key.lineId + 1, revision: 0 };
    this.line = line ?? undefined;
    this.port = this.last = this.pending = this.glyph = undefined;
    this.progress = -1;
    this.offset = this.published = line?.novel ? line.readOffset : undefined;
  }
  attach(port: TextMetricsPort) {
    this.port = port;
    this.layout();
    return () => {
      if (this.port === port) this.port = undefined;
    };
  }
  invalidate() {
    this.current = { ...this.key, revision: this.key.revision + 1 };
  }
  private get(request: Parameters<TextMetricsPort["measure"]>[1] = "extent", offset?: number) {
    const m = this.port?.measure(this.key, request, offset);
    const k = m?.key;
    if (k && k.playId === this.key.playId && k.lineId === this.key.lineId && k.revision === this.key.revision)
      return m;
  }
  height() {
    return this.get()?.panelHeight ?? 0;
  }
  hasMore() {
    const m = this.get();
    return m ? more(m) : !!this.line;
  }
  reveal(n: number) {
    this.progress = Math.floor(n);
  }
  private resized(m: Measure) {
    return (
      !this.last ||
      m.width !== this.last.width ||
      m.height !== this.last.height ||
      m.scrollHeight !== this.last.scrollHeight
    );
  }
  layout() {
    const line = this.line;
    if (!line || !this.port) return;
    const index = this.glyph?.offset ?? this.offset;
    const m = this.get("layout", index);
    if (!m) return;
    let top = m.scrollTop;
    if (this.resized(m)) {
      const view = m.viewportHeight ?? m.height;
      if (this.offset === line.textLen) top = m.scrollHeight;
      else if (m.anchor) {
        const { offset, top: y, bottom } = m.anchor;
        const h = bottom - y;
        const inset = this.glyph?.inset ?? (m.lineHeight - h) / 2;
        this.glyph = { offset, inset };
        top += y - Math.max(0, Math.min(inset, view - h));
      } else if (line.novel && line.start > 0 && m.currentFragmentTop !== undefined)
        top += m.currentFragmentTop - view * 0.15;
    }
    this.last = m;
    this.top = top === m.scrollTop ? top : this.port.scroll(this.key, Math.max(0, top));
    if (this.pending) this.turn(this.pending);
  }
  remember() {
    const m = this.get();
    if (!m || this.top === m.scrollTop || this.resized(m)) return false;
    this.top = m.scrollTop;
    const glyph = this.get("bookmark")?.firstVisible;
    this.glyph = glyph && { offset: glyph.offset, inset: glyph.top };
    if (!this.line?.novel || this.progress < this.line.textLen) return false;
    const offset = more(m) ? glyph?.offset : this.line.textLen;
    if (offset === undefined) return false;
    this.offset = offset;
    return offset !== this.published;
  }
  readOffset() {
    this.remember();
    return this.offset;
  }
  onOffset?: (offset: number) => void;
  publish() {
    if (this.offset !== undefined && this.published !== this.offset) {
      this.published = this.offset;
      this.onOffset?.(this.offset);
    }
  }
  page() {
    return this.turn(1);
  }
  previousPage() {
    return this.turn(-1);
  }
  private turn(direction: 1 | -1): boolean {
    if (!this.line) return false;
    // Most ADV passages fit. Only scan fragments when another page exists.
    const extent = this.get();
    const m = extent && direction === 1 && !this.line.novel && more(extent) ? this.get("page") : extent;
    if (!m || !this.port) {
      this.pending = direction;
      return true;
    }
    this.pending = undefined;
    if (direction === 1 ? !more(m) : m.scrollTop <= 1) return false;
    const step = pageStep(m.height, m.lineHeight, direction === 1 ? m.fragments : []);
    const top = this.port.scroll(this.key, m.scrollTop + direction * step);
    if (this.line.novel) {
      this.remember();
      this.publish();
    }
    return direction * (top - m.scrollTop) > 0;
  }
}
