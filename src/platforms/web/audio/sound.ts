import type { BnrRec } from "../../../engine/core/types.ts";
import type { Manifest } from "../../../engine/core/media.ts";
import { playEvents as applyEvents, type SoundState } from "../../../engine/core/sound.ts";
import * as sound from "../../../engine/media/sound.ts";
import { audio } from "./audio.ts";
export const captureSound = sound.captureSound.bind(null, audio);
export const refreshSavedMusic = sound.refreshSavedMusic.bind(null, audio);
export const restoreSound = sound.restoreSound.bind(null, audio);
export const prepareRestore = (state: SoundState | undefined, signal: AbortSignal) =>
  sound.prepareRestore(audio, state, signal);
export function playEvents(m: Manifest, scope: string, state: SoundState, events: BnrRec[], skip: boolean) {
  applyEvents(m, scope, state, events, skip, audio);
}
