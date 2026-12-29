import type { ReaderLine } from "../core/session.ts";

// Source offsets include ruby notation and count UTF-16 code units.
export function segmentRuns(line: Pick<ReaderLine, "text" | "start" | "runs">) {
  const result: { start: number; base: string; reading?: string; em?: number }[] = [];
  const { text, runs = [] } = line;

  const intervals = [0, line.start, text.length, ...runs.flatMap((run) => [run.start, run.end])]
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= text.length)
    .sort((a, b) => a - b);

  let offset = 0;
  for (const boundary of intervals) {
    if (boundary <= offset) continue;
    const start = offset;
    const ruby = runs.find((run) => run.start === start && run.ruby && run.end <= text.length);
    const end = ruby?.end ?? boundary;
    const size = ruby?.size ?? runs.find((run) => run.size && run.start <= start && run.end >= end)?.size;

    const content = text.slice(start, end);
    const reading = ruby?.ruby && content.endsWith("（" + ruby.ruby + "）") ? ruby.ruby : undefined;
    result.push({
      start,
      base: reading ? content.slice(0, -reading.length - 2) : content,
      reading,
      em: size ? Math.min(2, Math.max(0.85, size / 20)) : undefined,
    });
    offset = end;
  }
  return result;
}
export function revealRun(run: ReturnType<typeof segmentRuns>[number], n: number) {
  const base = Math.min(run.base.length, Math.max(0, Math.floor(n) - run.start));
  return {
    base,
    reading: run.base.length ? Math.round((base * (run.reading?.length ?? 0)) / run.base.length) : 0,
  };
}
