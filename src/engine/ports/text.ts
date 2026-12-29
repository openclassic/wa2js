export type LayoutKey = Readonly<{ playId: number; lineId: number; revision: number }>;
export type Glyph = { offset: number; top: number; bottom: number };
export interface Measure {
  key: LayoutKey;
  panelHeight: number;
  height: number;
  width: number;
  scrollHeight: number;
  scrollTop: number;
  lineHeight: number;
  viewportHeight?: number;
  fragments: readonly { top: number; bottom: number }[];
  firstVisible?: Glyph;
  anchor?: Glyph;
  currentFragmentTop?: number;
}
// Coordinates are relative to the viewport. Scroll returns the actual clamped top.
export interface TextMetricsPort {
  measure(
    key: LayoutKey,
    request: "extent" | "page" | "bookmark" | "layout",
    offset?: number,
  ): Measure | null;
  scroll(key: LayoutKey, top: number): number;
}
