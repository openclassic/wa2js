import type { CancelSource, HintSignal, PreloadPort } from "../ports/assets.ts";
import { postMovieSong, postMovieWipe } from "./lookahead.ts";
import type { Manifest } from "../data/manifest.ts";
import type { Runner } from "../core/runner.ts";

// A single confirmed transition owns the requests. The video and
// its trailing WAIT hand off to the same production images and SE channels.
// No scene state, audio clock or canvas is advanced by preparing them.
export class MovieHandoff<S extends HintSignal> {
  private readonly io: PreloadPort<S>;
  constructor(io: PreloadPort<S>) {
    this.io = io;
  }
  private active?: { runner: Runner; idx: number; controller: CancelSource<S> };
  private openingMask = new WeakMap<Runner, number>();
  cancel() {
    this.active?.controller.abort();
    this.active = undefined;
  }
  // The opening WAIT has no video transfer on 3G. Leaving the wait
  // cancels both the delay and an unfinished image before playback.
  prepareOpening(manifest: Manifest, runner: Runner) {
    if (!this.io.permitsConstrainedPreload()) return;
    const plan = postMovieWipe(manifest, runner, true);
    if (!plan) return;
    this.cancel();
    const idx = runner.idx;
    const delay = 450,
      wait = runner.events[idx - 1];
    // f0000 is 191666 B as WebP or 232308 B as PNG. Leave 200 ms for
    // request setup and decode. A transfer that cannot fit would be
    // discarded at movie start, then downloaded again after buffering.
    if (wait?.t === "effect" && wait.rec.ev === "wait") {
      const sample = this.io.sample();
      const bytes = manifest.losslessPlates?.includes(plan.pattern) ? 192000 : 233000;
      const budget = (Number(wait.rec.frames) * 1000) / 60 - delay - 200;
      if (sample && bytes * sample.ms > budget * sample.bytes) return;
    }
    const controller = this.io.controller();
    const { signal } = controller;
    this.active = { runner, idx, controller };
    const cancel = this.io.delay(delay, async () => {
      if (signal.aborted || runner.idx !== idx || !this.io.permitsConstrainedPreload()) return;
      this.io.preloadImage(plan.pattern, signal, "chapter");
      if ((await this.io.preparedImages([plan.pattern], signal)) && !signal.aborted)
        this.openingMask.set(runner, plan.idx);
    });
    signal.addEventListener("abort", cancel, { once: true });
  }
  async prepare(manifest: Manifest, runner: Runner, watching: boolean, remainingMs = 0) {
    const fast = this.io.permitsPreload();
    if (!fast && !this.io.permitsConstrainedPreload()) return;
    const plan = postMovieWipe(manifest, runner, watching);
    if (!plan || (this.active?.runner === runner && this.active.idx === plan.idx)) return;
    this.cancel();
    const end = this.io.now() + remainingMs;
    const { idx, pattern, plate, ambient, after, afterIdx } = plan;
    const controller = this.io.controller();
    const { signal } = controller;
    this.active = { runner, idx, controller };
    this.io.preloadImage(pattern, signal, "chapter");
    // The player can skip at any time. Finish the mask first: sharing
    // that request with ambient audio can stall the entire transition.
    const readyAtExit = !watching && this.openingMask.get(runner) === idx;
    if (readyAtExit) this.openingMask.delete(runner);
    if (!fast && !watching && !readyAtExit) return;
    if (fast) this.io.preloadImage(plate, signal, "chapter");
    if (!(await this.io.preparedImages([pattern], signal)) || signal.aborted || runner.idx > idx) return;
    if (
      !this.io.permitsPreload() &&
      !((readyAtExit || (watching && runner.idx < idx)) && this.io.permitsConstrainedPreload())
    )
      return;
    if (!fast) this.io.preloadImage(plate, signal, "chapter");
    const sound = ambient && this.io.audio.preloadEffect(ambient, signal);
    if (!after) return;
    // The one-shot can be much larger than the entire opening shot.
    // Only use spare time after both the art and the loop have arrived.
    const [ready] = await Promise.all([this.io.preparedImages([plate], signal), sound]);
    if (
      !ready ||
      signal.aborted ||
      runner.idx > afterIdx ||
      !(this.io.permitsPreload() || (watching && runner.idx < idx && this.io.permitsConstrainedPreload()))
    )
      return;
    await this.io.audio.preloadEffect(after, signal);
    // A buffered film can leave tens of seconds idle. Finish the smaller
    // mask first. A skip while either SE is loading must not start another
    // large transfer during the following WAIT or on the first line.
    const idle = () =>
      watching &&
      runner.idx === idx - 2 &&
      !signal.aborted &&
      (this.io.permitsPreload() || this.io.permitsConstrainedPreload());
    if (!idle()) return;
    const next = postMovieSong(manifest, runner);
    if (!next) return;
    this.io.preloadImage(next.pattern, signal, "chapter");
    if (!(await this.io.preparedImages([next.pattern], signal)) || !idle() || !this.io.audio.volumes.bgm)
      return;
    const start = this.io.now();
    if (!(await this.io.audio.preloadSong(next.song, signal)) || !idle() || !next.following) return;
    // The next confirmed original is smaller than the introductory song.
    // Allow a full song transfer again plus two seconds for jitter. With
    // little time remaining, leave the regular stage preview in charge.
    const now = this.io.now();
    if (end - now > Math.max(6000, now - start + 2000))
      this.io.preloadImage(next.following, signal, "chapter");
  }
}
