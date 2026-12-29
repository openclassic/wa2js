import type { Film, VideoEvent, VideoProgress } from "../ports/video.ts";

// A prebuffer reserves the first segment. A new playlist can reuse the URL
// but must never inherit the previous occurrence's decoder or completion.
export function storyFilms() {
  let serial = 0,
    current: Film | null = null,
    playlist: readonly string[] | null = null,
    segment = 0;
  return (movie: readonly string[] | null, index: number, buffer: string | null) => {
    const id = movie?.[index] ?? buffer;
    const adopt = current && !current.active && index === 0;
    if (!id) current = null;
    else {
      if (current?.id !== id || (!adopt && (playlist !== movie || segment !== index))) serial++;
      current = { owner: "story", key: serial, id, active: !!movie };
    }
    playlist = movie;
    segment = index;
    return current;
  };
}
export function quietTime(p: VideoProgress) {
  if (p.paused || p.seeking) return;
  const { seconds, duration, rate, lastRange } = p;
  const ready =
    seconds >= 2 &&
    Number.isFinite(duration) &&
    !!lastRange &&
    lastRange[0] <= seconds &&
    lastRange[1] >= duration - 0.05;
  return { ready, remainingMs: ((duration - seconds) * 1000) / rate };
}
export function videoPolicy(
  onFinish: () => void,
  onBuffered?: (ready: boolean, remainingMs: number) => void,
) {
  let current: Film | null = null;
  function finish() {
    if (!current?.active) return;
    current = null;
    onFinish();
  }
  function receive(e: VideoEvent) {
    if (!current?.active || e.owner !== current.owner || e.key !== current.key) return false;
    if (e.type === "ended") finish();
    if (e.type === "progress") {
      const time = quietTime(e.progress);
      if (time) onBuffered?.(time.ready, time.remainingMs);
    }
    return true;
  }
  return {
    set: (film: Film | null) => {
      current = film;
    },
    finish,
    receive,
  };
}
