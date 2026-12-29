import { clone } from "../core/clone.ts";
import type { AudioPort, SoundPlayback, RestorePlan } from "../ports/audio.ts";
import type { SoundPart } from "../core/sound.ts";
import { concert, validSoundState, type SoundState } from "../core/sound.ts";
import type { SaveBlob } from "../core/save.ts";
export type { SoundState } from "../core/sound.ts";

export function captureSound(audio: Pick<SoundPlayback, "position">, state: SoundState): SoundState {
  const copy = clone(state);
  for (const [key, cue] of Object.entries(copy)) {
    // Replay the current spoken line in full. Keep ongoing ambience, backing
    // vocals and layered instrumental tracks aligned on their audio timeline.
    if (!cue || (key === "voice0" && !cue.loop)) continue;
    const position = audio.position(key, cue.url, cue.tail);
    if (position) cue.position = position;
    else if (!cue.loop) delete copy[key];
  }
  return copy;
}

export function refreshSavedMusic(
  audio: Pick<SoundPlayback, "position">,
  blob: SaveBlob | null,
): SaveBlob | null {
  if (!blob?.sound) return blob;
  return { ...blob, sound: captureSound(audio, blob.sound) };
}

export function prepareRestore<S>(
  audio: Pick<AudioPort<S>, "volumes" | "prepareRestore">,
  state: SoundState | undefined,
  signal: S,
) {
  if (!validSoundState(state)) return;
  const urls: string[] = [];
  // Match restore order. Only the main line and the current segment of
  // the song are useful immediately. Layered effects wait for commit.
  for (const [key, c] of Object.entries(state)) {
    if (!c?.vol) continue;
    if (key === "bgm" && audio.volumes.bgm) urls.push(c.position?.part === 1 ? c.tail! : c.url);
    if (key === "voice0" && audio.volumes.voice) urls.push(c.url);
  }
  return audio.prepareRestore(urls, signal);
}

export function restoreSound(audio: SoundPlayback, state?: SoundState, prepared?: RestorePlan) {
  return prepared ? prepared(() => startSound(audio, state)) : startSound(audio, state);
}

function startSound(audio: SoundPlayback, state?: SoundState) {
  audio.stopAll();
  if (!validSoundState(state)) return {};
  const effects: SoundPart[] = [];
  for (const [key, c] of Object.entries(state)) {
    if (!c) continue;
    if (key === "bgm") void audio.playBgm(c.url, 0, c.tail, c.loop, c.vol, c.position);
    else if (key.startsWith("voice"))
      void audio.playVoice(c.url, Number(key.slice(5)), c.loop, c.vol, c.position);
    else
      effects.push({
        url: c.url,
        ch: Number(key.slice(2)),
        loop: c.loop,
        vol: c.vol,
        fadeMs: 0,
        offset: c.position,
      });
  }
  if (effects.length) {
    const song = effects.find((p) => p.ch === 2 && !p.loop && concert(p.url));
    if (song) song.concert = true;
    void audio.playTogether(effects);
  }
  return clone(state);
}
