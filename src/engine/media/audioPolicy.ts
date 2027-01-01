import type { AudioFacts } from "../ports/audio.ts";
import type { MusicPosition } from "../core/sound.ts";

// A live read after a cue must see even an unscheduled channel.
export class AudioPolicy {
  private readonly read: () => AudioFacts;
  constructor(read: () => AudioFacts) {
    this.read = read;
  }
  channelActive(key: string) {
    return this.read().channels.some((c) => c.key === key);
  }
  private busy(key: string) {
    const f = this.read();
    return (
      f.running &&
      (key.startsWith("voice") || f.seEnabled) &&
      f.channels.some((c) => c.key === key && c.audible && !c.stalled)
    );
  }
  voiceBusy(ch = 0) {
    return this.busy("voice" + ch);
  }
  effectBusy(ch: number) {
    return this.busy("se" + ch);
  }
  private dialogue(url?: string) {
    const f = this.read();
    if (f.running)
      return f.channels.find(
        (c) =>
          c.key === "voice0" && (!url || c.url === url) && !c.loop && c.scheduled && c.audible && !c.stalled,
      );
  }
  voicePlaying(url?: string) {
    return !!this.dialogue(url);
  }
  voiceWindow(url: string) {
    const c = this.dialogue(url);
    if (c && !c.replay) return c.voiceWindow;
  }
  voiceStarted(ch: number) {
    const c = this.read().channels.find((c) => c.key === "voice" + ch && c.audible && !c.replay);
    return c && (c.voiceWindow?.elapsed ?? 0) > 0;
  }
  voicePending(ch: number) {
    const f = this.read();
    return (
      f.running &&
      f.channels.some(
        (c) => c.key === "voice" + ch && c.audible && !c.replay && (!c.scheduled || c.awaitingRender),
      )
    );
  }
  effectPending(ch: number) {
    const f = this.read();
    return (
      f.running &&
      f.seEnabled &&
      f.channels.some(
        (c) =>
          c.key === "se" + ch &&
          c.audible &&
          ((!c.scheduled && !c.hasClock) || c.awaitingRender) &&
          c.concert !== "anchored",
      )
    );
  }
  effectLoading(ch: number) {
    return this.read().channels.some((c) => c.key === "se" + ch && !c.scheduled);
  }
  get effectStarting() {
    return this.read().channels.some((c) => c.key.startsWith("se") && !c.scheduled);
  }
  holds() {
    const f = this.read();
    const concertPending =
      f.running && f.seEnabled && f.channels.some((c) => c.audible && c.concert === "waiting");
    return {
      startupPending:
        f.running &&
        f.channels.some(
          (c) =>
            c.audible &&
            c.scheduled &&
            c.awaitingRender &&
            (c.key.startsWith("voice") || (c.key.startsWith("se") && f.seEnabled)),
        ),
      concertPending,
      ensemblePending:
        concertPending ||
        (f.running &&
          f.seEnabled &&
          f.channels.some((c) => c.audible && c.synchronizing && c.concert === "none")),
    };
  }
  get waitingForConcert() {
    return this.holds().concertPending;
  }
  get waitingForEnsemble() {
    return this.holds().ensemblePending;
  }
}

export type Concert = { anchor?: number };
// Arrival, failure and cancellation share one idempotent receipt per stem.
// The deadline uses wall time, but all parts start on the same sample clock.
export function ensemble(
  count: number,
  live: boolean,
  audible: boolean,
  seconds: () => number,
  delay: (ms: number, run: () => void) => () => void,
) {
  const concert: Concert | undefined = live ? {} : undefined;
  let release!: (time: number) => void;
  const ready = new Promise<number>((resolve) => {
    release = resolve;
  });
  let cancel: (() => void) | undefined;
  const start = () => {
    if (concert?.anchor !== undefined) return;
    cancel?.();
    const when = seconds() + 0.02;
    if (concert) concert.anchor = when;
    release(when);
  };
  if (live) {
    if (audible) cancel = delay(2000, start);
    else start();
  }
  const arrivals = Array.from({ length: count }, () => {
    let arrived = false;
    return () => {
      if (!arrived && --count === 0) start();
      arrived = true;
      return ready;
    };
  });
  return { concert, arrivals };
}
export function pendingPosition(offset: MusicPosition, now: number, anchor?: number) {
  return { ...offset, seconds: offset.seconds + (anchor === undefined ? 0 : Math.max(0, now - anchor)) };
}
// Positions are relative to the actual decoded part, not the containing song.
export function musicPosition(
  start: MusicPosition,
  lengths: number[],
  loop: boolean,
  elapsed: number,
): MusicPosition {
  let part = start.part;
  let seconds = start.seconds + Math.max(0, elapsed);
  if (!part && lengths.length === 2 && seconds >= lengths[0]) {
    part = 1;
    seconds -= lengths[0];
  }
  const duration = lengths[part];
  if (!(duration > 0)) return { part, seconds: 0 };
  return { part, seconds: loop && seconds >= duration ? seconds % duration : Math.min(seconds, duration) };
}
