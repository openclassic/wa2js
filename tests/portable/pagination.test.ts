import { test, expect, vi } from "vite-plus/test";
import { pageStep } from "../../src/engine/reading/pagination";
import { segmentRuns, revealRun } from "../../src/engine/reading/runs";
import { ReadingState, type Measure, type TextMetricsPort } from "../../src/engine";

test("ADV keeps a clipped mixed-size row together and returns to its exact origin", () => {
  const fragments = [
    { top: 5, bottom: 25 },
    { top: 34, bottom: 55 },
    { top: 66, bottom: 85 },
    { top: 62, bottom: 86 },
  ];
  expect(pageStep(80, 30, fragments)).toBe(59);
  expect(pageStep(86, 30, fragments)).toBe(60);
  const state = new ReadingState(1);
  state.begin({ novel: false, textLen: 80, start: 0 });
  let top = 0;
  state.attach({
    measure: (key) => ({
      key,
      width: 200,
      height: 80,
      panelHeight: 100,
      scrollHeight: 180,
      scrollTop: top,
      lineHeight: 30,
      fragments,
    }),
    scroll: (_, n) => (top = Math.max(0, n)),
  });
  expect(state.page()).toBe(true);
  expect(top).toBe(59);
  expect(state.previousPage()).toBe(true);
  expect(top).toBe(0);
});
test("ruby reveals proportionally while offsets retain reading punctuation and UTF-16", () => {
  const runs = segmentRuns({
    text: "😀明日（あした）末",
    start: 2,
    runs: [
      { start: 2, end: 9, ruby: "あした", size: 50 },
      { start: 9, end: 10, size: 5 },
    ],
  });
  expect(runs.map((r) => [r.start, r.base, r.em])).toEqual([
    [0, "😀", undefined],
    [2, "明日", 2],
    [9, "末", 0.85],
  ]);
  expect(revealRun(runs[1], 3)).toEqual({ base: 1, reading: 2 });
  expect(revealRun(runs[1], 9)).toEqual({ base: 2, reading: 3 });
});
test("only revealed novel input publishes, enlarged reflow preserves glyph inset and bottom", () => {
  const reading = new ReadingState(3);
  const m: Omit<Measure, "key"> = {
    width: 300,
    height: 90,
    panelHeight: 120,
    scrollTop: 0,
    scrollHeight: 400,
    lineHeight: 30,
    fragments: [],
    firstVisible: { offset: 11, top: 5, bottom: 25 },
  };
  const metrics: TextMetricsPort = {
    measure: (key) => ({ ...m, key }),
    scroll: (_, top) => (m.scrollTop = Math.min(top, m.scrollHeight - m.height)),
  };
  reading.begin({ start: 0, novel: true, textLen: 80 });
  reading.attach(metrics);
  const publish = (reading.onOffset = vi.fn());
  m.scrollTop = 10;
  expect(reading.readOffset()).toBeUndefined();
  reading.reveal(80);
  m.scrollTop = 30;
  reading.remember();
  reading.publish();
  expect(publish).toHaveBeenCalledWith(11);
  m.lineHeight = 45;
  m.scrollHeight = 600;
  m.anchor = { offset: 11, top: 50, bottom: 80 };
  reading.invalidate();
  reading.layout();
  expect(m.scrollTop).toBe(75);
  m.scrollTop = 510;
  expect(reading.readOffset()).toBe(80);
  reading.publish();
  m.scrollHeight = 900;
  reading.layout();
  expect(m.scrollTop).toBe(810);
  reading.remember();
  reading.publish();
  expect(publish.mock.calls).toEqual([[11], [80]]);
});
