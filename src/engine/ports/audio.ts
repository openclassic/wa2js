import type { MusicPosition, Playback } from "../core/sound.ts";
import type { VoiceMix } from "../core/voiceMix.ts";

export type ReplayResult = "ended" | "cancelled" | "failed";
export type RestorePlan = <T>(start: () => T) => T;
export interface ChannelFact {
  key: string;
  url: string;
  tail?: string;
  loop: boolean;
  scheduled: boolean;
  awaitingRender?: boolean;
  stalled?: boolean;
  hasClock: boolean;
  synchronizing: boolean;
  concert: "none" | "waiting" | "anchored";
  audible: boolean;
  replay: boolean;
  position?: MusicPosition;
  durationSec?: number;
  voiceWindow?: { elapsed: number; remaining: number };
}
export interface AudioFacts {
  running: boolean;
  supported: boolean;
  seEnabled: boolean;
  channels: readonly ChannelFact[];
}
export interface AudioWarm<S> {
  readonly volumes: { bgm: number; voice: number; se: number };
  prepareRestore(urls: string[], signal: S): RestorePlan | undefined;
  preloadSong(url: string, signal: S): Promise<boolean>;
  preloadEffect(url: string, signal: S): Promise<void>;
  cancelSongPreload(): void;
  cancelEffectPreloads(): void;
  voicesReady(urls: string[]): boolean;
}
export interface SoundPlayback extends Playback {
  playBgm(
    url: string,
    ms: number,
    tail: string | undefined,
    loop: boolean,
    vol: number,
    pos?: MusicPosition,
  ): void;
  playVoice(url: string, ch: number, loop: boolean, vol: number, pos?: MusicPosition): void;
  position(key: string, url: string, tail?: string): MusicPosition | undefined;
  stopAll(): void;
}
export interface AudioPort<S> extends SoundPlayback, AudioWarm<S> {
  facts(): AudioFacts;
  unlock(): void;
  resume(): void;
  suspend(): void;
  setBgmDuck(active: boolean): void;
  mixVolumes(
    volumes: AudioWarm<S>["volumes"],
    roles: Record<string, string> | undefined,
    mix: VoiceMix,
  ): void;
  replayVoice(url: string): Promise<ReplayResult>;
  stopReplay(): void;
  leaveVoiceLine(): void;
}
