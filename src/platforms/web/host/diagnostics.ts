import type { GameSession } from "../../../engine/core/session";
import { audio } from "../audio/audio";
import { recentFailures } from "../assets/loadStatus";
import type { RenderFrame } from "../../../engine/ports/stage";

export interface ReadingSurface {
  reveal(n: number): void;
  tickWindow(ms: number): void;
  tickPlate(ms: number): void;
  plateActive(): boolean;
  focusChoice(index: number): void;
  rects(): number[][];
  fading(): boolean;
  hasMore(): boolean;
}
type Debug = Window & {
  __wa2Load?: unknown;
  __wa2Audio?: unknown;
  __wa2?: unknown;
  __wa2LoadFailures?: typeof recentFailures;
};

export function diagnostics(session: GameSession, reading: () => ReadingSurface | null, startIdx?: number) {
  const debug = window as Debug;
  const load = (debug.__wa2Load = (id: string) => session.start(id));
  debug.__wa2Audio = audio;
  debug.__wa2LoadFailures = recentFailures;
  return {
    dispose() {
      if (debug.__wa2Load !== load) return;
      delete debug.__wa2Load;
      delete debug.__wa2Audio;
      delete debug.__wa2;
      delete debug.__wa2LoadFailures;
    },
    frame(stage: RenderFrame, ascp: string) {
      if (debug.__wa2Load !== load) return;
      const runner = session.runner!;
      const choices = session.choices;
      const bgUrls = stage.backgroundIds;
      // test hook: lets the headless acceptance run detect and click choices
      (window as unknown as { __wa2?: unknown }).__wa2 = {
        options: choices.map((c) => c.text),
        choices: choices.length,
        get rects() {
          return reading()?.rects() ?? [];
        },
        get hover() {
          return choices.length ? session.selected : -1;
        },
        scene: runner.scene,
        get deadline() {
          return runner.dialogueDeadline;
        },
        get clockMs() {
          return runner.clockMs;
        },
        get layerMs() {
          return runner.layerMs;
        },
        get truncated() {
          return reading()?.hasMore() ?? false;
        },
        line: session.line?.excerpt.slice(0, 16) ?? null,
        paragraph: runner.paragraph,
        paragraphs: runner.paragraphs,
        get reveal() {
          return Math.floor(session.reveal);
        },
        textLen: session.line?.textLen ?? 0,
        get movie() {
          const mp = session.movie;
          return mp ? [session.movieIndex, mp.length] : null;
        },
        bg: runner.bg,
        stems: runner.bgStems,
        bgUrls,
        ascp,
        get voice() {
          return audio.lastVoice;
        },
        get voicePlays() {
          return audio.voicePlays;
        },
        get sePlays() {
          return audio.sePlays;
        },
        get idx() {
          return session.runner?.idx ?? -1;
        },
        get startIdx() {
          return startIdx;
        },
        get sprCount() {
          return Object.keys(session.runner?.sprites ?? {}).length;
        },
        get sprKeys() {
          return Object.keys(session.runner?.sprites ?? {});
        },
        get evs() {
          return (session.runner?.events ?? []).slice(0, 5).map((e) => e.t);
        },
        get bgFading() {
          return stage.fading;
        },
        get choiceFading() {
          return reading()?.fading() ?? false;
        },
        get audioState() {
          return audio.state();
        },
      };
    },
  };
}
