import type { Route, Scenario } from "../core/flow.ts";
import type { Manifest } from "../core/media.ts";
import type { Choice, Runner } from "../core/runner.ts";
import type { SaveBlob } from "../core/save.ts";
import type { SceneWait } from "../core/session.ts";
import type { Playback, SoundState } from "../core/sound.ts";

export type SceneData = {
  id: string;
  txt: string;
  banks?: Partial<Record<"zh" | "ja", string>>;
  program: Scenario;
};
export type Transition = { route: Route; idx?: number; label?: number; chroma: Runner["chroma"] };

/** All ports except script data and media metadata are optional. Playback
 * observes cues; the session owns the logical channels even without a mixer. */
export interface SessionPorts {
  manifest: Manifest;
  loadScene(id: string, blob?: SaveBlob | null, transition?: Transition): SceneData | Promise<SceneData>;
  returnSites?: Record<string, { scene: string; idx: number; label: number }[]>;
  sceneReady?(data: SceneData, runner: Runner, blob?: SaveBlob | null): void;
  sceneFailed?(id: string, error: unknown, invalidSave: boolean, retry: () => void): void;
  now?(): string;
  changed?(): void;
  toast?(message: string, error?: boolean): void;
  exit?(): void;
  singleScene?: boolean;
  closeMenu?(): void;
  flags?(): number[];
  unlock?(flags: number[]): void;
  hasRead?(runner: Runner): boolean;
  markRead?(runner: Runner): void;
  noteChoice?(save: SaveBlob): Set<number> | undefined;
  noteSelection?(route: Route, save: SaveBlob | null, choice: Choice): void;
  rememberChoice?(save: SaveBlob | null, trail: Route["trail"]): boolean;
  clearChoice?(): void;
  autosave?(save: SaveBlob, preserve: boolean): boolean;
  updateOffset?(previous: SaveBlob, next: SaveBlob): boolean;
  save?(slot: number, save: SaveBlob): boolean;
  writeQuick?(save: SaveBlob): boolean;
  readQuick?(): SaveBlob | null;
  checkpoint?(save: SaveBlob): boolean;
  playback?: Playback;
  leaveVoice?(): void;
  restoreSound?(state: SoundState): void;
  captureSound?(state: SoundState): SoundState;
  voicePlaying?(url?: string): boolean;
  voiceBusy?(channel: number): boolean;
  effectBusy?(channel: number): boolean;
  voiceStarted?(channel: number): boolean | undefined;
  voicePending?(channel: number): boolean;
  effectPending?(channel: number): boolean;
  channelActive?(key: string): boolean;
  weather?(runner: Runner): Runner["weather"];
  reading?(): {
    height(): number;
    readOffset(): number | undefined;
    hasMore(): boolean;
    page(): boolean;
    previousPage(): boolean;
    focusChoice(index: number): void;
  } | null;
  cancelMovieHandoff?(): void;
  waitStarted?(runner: Runner, wait: SceneWait): void;
  waitFrame?(wait: SceneWait, ms: number): void;
  waitEnded?(runner: Runner, wait: SceneWait, tapped: boolean): void;
}
