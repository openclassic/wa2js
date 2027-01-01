import { expect, test, vi } from "vite-plus/test";
import { AudioPolicy, ensemble, pendingPosition, musicPosition } from "../../src/engine/media/audioPolicy";
import type { AudioFacts, ChannelFact, SoundPlayback } from "../../src/engine/ports/audio";
import { playEvents, scriptGain, type SoundState } from "../../src/engine/core/sound";
import { captureSound, restoreSound, prepareRestore } from "../../src/engine/media/sound";
import { TitleBgmController } from "../../src/engine/media/titleBgm";
import { manifest } from "../helpers/headlessHarness";

function playback() {
  return {
    playTogether: vi.fn(),
    playBgm: vi.fn(),
    playVoice: vi.fn(),
    playSe: vi.fn(),
    prepareSe: vi.fn(),
    stop: vi.fn(),
    level: vi.fn(),
    stopAll: vi.fn(),
    position: vi.fn(),
  } satisfies SoundPlayback;
}
test("pending, occupied, busy and audible are independent facts", () => {
  const c: ChannelFact = {
    key: "se2",
    url: "clip",
    loop: false,
    scheduled: false,
    hasClock: false,
    synchronizing: true,
    concert: "waiting",
    audible: true,
    replay: false,
  };
  const f: AudioFacts = { channels: [c], running: true, supported: true, seEnabled: true };
  const p = new AudioPolicy(() => f);
  expect([p.effectPending(2), p.channelActive("se2"), p.effectBusy(2), p.waitingForConcert]).toEqual([
    true,
    true,
    true,
    true,
  ]);
  f.running = false;
  expect([p.effectPending(2), p.channelActive("se2"), p.effectBusy(2), p.waitingForConcert]).toEqual([
    false,
    true,
    false,
    false,
  ]);
  f.running = true;
  f.seEnabled = false;
  expect(p.effectPending(2)).toBe(false);
  f.seEnabled = true;
  c.concert = "anchored";
  expect([p.effectPending(2), p.effectStarting, p.waitingForEnsemble]).toEqual([false, true, false]);
  c.concert = "none";
  c.hasClock = true;
  expect(p.waitingForEnsemble).toBe(true);
  expect(p.effectPending(2)).toBe(false);
  c.key = "voice0";
  c.voiceWindow = { elapsed: 0.3, remaining: 7 };
  expect(p.voicePlaying()).toBe(false);
  c.scheduled = true;
  expect(p.voiceWindow("clip")).toEqual(c.voiceWindow);
  c.replay = true;
  expect(p.voiceWindow("clip")).toBeUndefined();
  c.audible = false;
  expect(p.voicePlaying()).toBe(false);
  c.loop = true;
  expect(p.channelActive("voice0")).toBe(true);
  expect(p.voiceBusy()).toBe(false);
});

test.each([
  ["1008", 9779, false],
  ["1008_030", 9780, true],
] as const)("%s keeps 3020 in its script tick", (_, id, same) => {
  const a = playback(),
    state: SoundState = {};
  const song = { ev: "seCh", id, ch: 2, mode: 0, vol: 120 },
    crowd = { ev: "seCh", id: 3020, ch: 0, mode: 0 };
  playEvents(manifest, "ic", state, same ? [song, crowd] : [song], false, a);
  if (!same) playEvents(manifest, "ic", state, [crowd], false, a);
  const group = a.playTogether.mock.calls[0][0];
  expect(group).toHaveLength(same ? 2 : 1);
  expect(group[0]).toMatchObject({ concert: true, vol: scriptGain(120) });
  expect(a.playSe).toHaveBeenCalledTimes(same ? 0 : 1);
});

test("one failure or cancellation counts once, live timeout anchors late stems", async () => {
  let now = 2,
    expire = () => {};
  const delay = vi.fn((ms: number, fn: () => void) => {
    expect(ms).toBe(2000);
    expire = fn;
    return () => {
      expire = () => {};
    };
  });
  const ordinary = ensemble(3, false, true, () => now, delay);
  const [decoded, failed, cancelled] = ordinary.arrivals;
  const first = decoded();
  void failed();
  void failed();
  expect(delay).not.toHaveBeenCalled();
  now = 4;
  void cancelled();
  expect(await first).toBe(4.02);
  const live = ensemble(2, true, true, () => now, delay);
  const ready = live.arrivals[0]();
  expect(live.concert?.anchor).toBeUndefined();
  now = 6;
  expire();
  now = 9;
  expect(await ready).toBe(6.02);
  expect(await live.arrivals[1]()).toBe(6.02);
  const offset = pendingPosition({ part: 0, seconds: 1 }, now, live.concert?.anchor);
  expect(offset.seconds).toBeCloseTo(3.98);
  expect(musicPosition(offset, [3], false, 0).seconds).toBe(3);
  expect(ensemble(2, true, false, () => now, delay).concert?.anchor).toBe(9.02);
});
test("restore adopts only B and dialogue, preserving saved gain and concert seek", () => {
  const a = playback();
  const state: SoundState = {
    bgm: {
      url: "assets/audio/bgm/root/bgm00001.ogg",
      tail: "assets/audio/bgm/root/bgm00002.ogg",
      vol: 0.8,
      loop: true,
    },
    voice0: { url: "assets/audio/voice/root/v00001.ogg", vol: 1, loop: false },
    se2: { url: "assets/audio/se/ic/se00826.ogg", vol: 0.45, loop: false },
    se3: { url: "assets/audio/se/ic/se00827.ogg", vol: 1, loop: false },
  };
  a.position.mockImplementation((k: string) =>
    k === "se3" ? undefined : { part: k === "bgm" ? 1 : 0, seconds: 3 },
  );
  const copy = captureSound(a, state);
  expect(copy.voice0?.position).toBeUndefined();
  expect(copy.se3).toBeUndefined();
  expect(state.bgm?.position).toBeUndefined();
  const prepare = vi.fn(() => undefined);
  prepareRestore({ volumes: { bgm: 1, voice: 1, se: 1 }, prepareRestore: prepare }, copy, 1);
  expect(prepare).toHaveBeenCalledWith([state.bgm?.tail, state.voice0?.url], 1);
  restoreSound(a, copy);
  expect(a.playTogether.mock.calls[0][0][0]).toMatchObject({
    concert: true,
    vol: 0.45,
    offset: { part: 0, seconds: 3 },
  });
  expect(a.playBgm.mock.calls[0][5]).toEqual({ part: 1, seconds: 3 });
});
test("track 31 resumes synchronously, survives settings and yields ownership", () => {
  const a = playback();
  let bgm: string | null = null;
  const player = { ...a, state: () => ({ bgm }), resume: vi.fn() };
  const title = new TitleBgmController(player);
  const ctx = { screen: "title", manifest, overlay: null, bgmVolume: 1, startupMovie: false } as const;
  title.sync(ctx);
  bgm = a.playBgm.mock.calls[0][0];
  expect(a.playBgm.mock.calls[0][1]).toBe(1200);
  title.unlock();
  expect(player.resume).toHaveBeenCalledOnce();
  title.sync({ ...ctx, overlay: "settings" });
  expect(a.playBgm).toHaveBeenCalledOnce();
  title.sync({ ...ctx, overlay: "gallery" });
  expect(a.stop).not.toHaveBeenCalled();
  title.sync({ ...ctx, overlay: "gallery", galleryMovie: true });
  expect(a.stop).toHaveBeenCalledWith("bgm", 0);
  title.sync(ctx);
  title.sync({ ...ctx, startupMovie: true });
  expect(a.stop).toHaveBeenLastCalledWith("bgm", 0);
  title.sync(ctx);
  bgm = "game";
  title.stop();
  expect(a.stop).toHaveBeenCalledTimes(2);
});
