import { test, expect, vi } from "vite-plus/test";
import {
  createPlayController,
  SceneLibrary,
  type AudioPort,
  type PreloadPort,
  type VideoEvent,
  type TextMetricsPort,
  type RenderFrame,
} from "../../src/engine";
import { DEFAULT_SETTINGS } from "../../src/engine/persistence/settings";
import { manifest, loadScene } from "../helpers/headlessHarness";
import { at, setup } from "./memory";

async function open(replay = false) {
  const memory = setup();
  const noop = () => {};
  const audio: AudioPort<AbortSignal> = {
    facts: () => ({ running: true, supported: true, seEnabled: true, channels: [] }),
    unlock: noop,
    resume: vi.fn(),
    suspend: vi.fn(),
    setBgmDuck: vi.fn(),
    mixVolumes: noop,
    replayVoice: async () => "ended",
    stopReplay: noop,
    leaveVoiceLine: noop,
    playTogether: noop,
    playBgm: noop,
    playVoice: noop,
    playSe: noop,
    prepareSe: noop,
    stop: noop,
    level: noop,
    position: () => undefined,
    stopAll: noop,
    volumes: { bgm: 0, voice: 0, se: 0 },
    prepareRestore: () => undefined,
    preloadSong: async () => false,
    preloadEffect: async () => {},
    cancelSongPreload: noop,
    cancelEffectPreloads: noop,
    voicesReady: () => true,
  };
  const frames: RenderFrame[] = [];
  let now = 0;
  const preload: PreloadPort<AbortSignal> = {
    audio: {
      ...audio,
      effectStarting: false,
      effectLoading: () => false,
      voiceBusy: () => false,
      voiceWindow: () => undefined,
    },
    now: () => now,
    controller: () => new AbortController(),
    delay: () => noop,
    frame: () => noop,
    sample: () => undefined,
    permitsPreload: () => false,
    permitsConstrainedPreload: () => false,
    watchPreload: () => noop,
    preloadImage: () => false,
    preloadPreview: noop,
    preparedImages: async () => false,
    cachedImage: () => false,
    prepareSavedFrame: noop,
    prepareSavedPreview: noop,
  };
  const library = new SceneLibrary<AbortSignal>(manifest, {
    async readText(_, key) {
      const data = loadScene(key.split("/").pop()!.split(".")[0]);
      return key.endsWith(".txt") ? data.txt : JSON.stringify(data.program);
    },
    prefetch() {
      const c = new AbortController();
      return { signal: c.signal, abort: () => c.abort(), finish: noop };
    },
  });
  const text: TextMetricsPort = {
    measure: (key) => ({
      key,
      height: 90,
      width: 320,
      panelHeight: 140,
      scrollHeight: 90,
      scrollTop: 0,
      lineHeight: 30,
      fragments: [],
    }),
    scroll: () => 0,
  };
  const exit = vi.fn();
  const play = createPlayController(
    { playId: 4, startScene: "1001", manifest, settings: { ...DEFAULT_SETTINGS, skipUnread: true }, replay },
    {
      db: memory.db,
      now: () => at,
      exit,
      preload,
      audio,
      library,
      text,
      reduced: true,
      stage: {
        assets: { image: () => undefined },
        present(frame) {
          frames.push(frame);
          return { accepted: true, frameId: frame.frameId };
        },
        capture: async () => undefined,
        dispose: noop,
      },
    },
  );
  await play.start();
  const film = play.binding.read().movie!;
  expect(film.active).toBe(true);
  let receive!: (e: VideoEvent) => void;
  const applied = vi.fn();
  play.attachVideo(
    {
      listen(fn) {
        receive = fn;
        return noop;
      },
      set: applied,
      command: noop,
    },
    film.key,
    noop,
  );
  expect(applied).toHaveBeenCalledWith(film);
  receive({ ...film, key: film.key + 1, type: "ended" });
  expect(play.binding.read().movie).toEqual(film);
  receive({ ...film, type: "ended" });
  receive({ ...film, type: "ended" });
  expect(play.session.runner?.idx).toBe(12);
  expect(play.binding.read().movie).toBeNull();
  return {
    ...memory,
    exit,
    play,
    audio,
    frames,
    library,
    text,
    send: play.binding.send,
    frame: (ms: number, blocked = false) => play.frame((now += ms), blocked),
  };
}

test("a loading ending card requests frames until automatic exit at 1800 ms", async () => {
  const { play, library, frame, exit } = await open();
  vi.spyOn(library, "load").mockResolvedValueOnce({
    id: "2001",
    txt: "",
    program: { entry: { 0: 0 }, ops: [{ t: "end" }] },
  });
  await play.session.start("2001");
  expect(play.session.loading).toBe(true);
  expect(play.session.endCard).toBe("END");
  for (let elapsed = 0; elapsed < 1800; elapsed += 20) {
    expect(exit).not.toHaveBeenCalled();
    expect(play.nextFrameMs).toBe(0);
    frame(20);
  }
  expect(exit).toHaveBeenCalledTimes(1);
  expect(play.nextFrameMs).toBe(Infinity);
  play.dispose();
});

test("movie handoff, panel and modal pause, hidden suspend and resume without catch-up", async () => {
  const { play, audio, frames, frame, send, tab } = await open();
  frame(20);
  expect(frames).toHaveLength(1);
  send({ type: "openPanel", panel: "menu" });
  send({ type: "advance" });
  frame(600);
  send({ type: "closePanel" });
  frame(600, true);
  expect(play.session.stageTime).toBe(20);
  play.dispatch({ type: "advance" }, true);
  expect(play.session.runner?.idx).toBe(12);
  play.visibility(true);
  frame(8000);
  expect(tab.writes).toBeGreaterThan(0);
  expect(audio.suspend).toHaveBeenCalledOnce();
  play.visibility(false);
  frame(10);
  expect(play.session.stageTime).toBe(30);
  expect(audio.resume).toHaveBeenCalledOnce();
  play.dispose();
});
test("system panel cleanup publishes once even when loading blocks user input", async () => {
  const { play, send } = await open();
  send({ type: "openPanel", panel: "save" });
  play.session.cancel();
  const changed = vi.fn();
  play.binding.subscribe(changed);
  send({ type: "closePanel" });
  expect(play.binding.read().panel).toBe("save");
  play.closePanel();
  expect(play.binding.read().panel).toBeNull();
  expect(changed).toHaveBeenCalledOnce();
  play.dispose();
});

test("stale layout cannot advance and a matching retry only pages", async () => {
  const { play, text, send } = await open();
  const stale = play.reading.key;
  play.reading.invalidate();
  let key = stale;
  play.reading.attach({ ...text, measure: () => text.measure(key, "extent") });
  send({ type: "advance" });
  expect(play.reading.hasMore()).toBe(true);
  key = play.reading.key;
  play.reading.layout();
  expect(play.session.runner?.idx).toBe(12);
  send({ type: "advance" });
  expect(play.session.runner?.idx).toBe(15);
  play.dispose();
});
test("quick save, advance and load in one frame restore the original stop", async () => {
  const { play, send, db } = await open();
  send({ type: "quickSave" });
  expect(db.readQuick()?.idx).toBe(12);
  send({ type: "advance" });
  expect(play.session.runner?.idx).toBe(15);
  send({ type: "quickLoad" });
  await vi.waitFor(() => expect(play.session.loading).toBe(false));
  expect(play.session.runner?.idx).toBe(12);
  play.dispose();
});
test("replay has no durable or tab writes even through suspend and stale sends", async () => {
  const { play, durable, tab, send } = await open(true);
  send({ type: "quickSave" });
  send({ type: "advance" });
  play.suspend();
  play.dispose();
  play.dispose();
  send({ type: "quickSave" });
  expect([durable.writes, tab.writes]).toEqual([0, 0]);
});
test("real frame consumes one skip pulse while virtual time drains several", async () => {
  const { play, frame, send } = await open();
  send({ type: "toggleSkip" });
  frame(640);
  expect(play.session.runner?.idx).toBe(15);
  expect(play.session.stageTime).toBe(100);
  play.tick(640);
  expect(play.session.runner!.idx).toBeGreaterThan(15);
  expect(play.session.stageTime).toBe(740);
  play.dispose();
});

test("context restoration repaints the paused scene after a failed load, never during the request", async () => {
  const { play, frame, frames, library } = await open();
  frame(10);
  vi.spyOn(library, "load").mockRejectedValueOnce(new Error("offline"));
  const request = play.session.start("1002");
  play.restored();
  frame(10);
  expect(frames).toHaveLength(1);
  await request;
  expect(play.session.loading).toBe(true);
  expect(play.binding.read().request?.retry).toBe(true);
  frame(10);
  expect(frames).toHaveLength(2);
  play.restored();
  frame(10);
  expect(frames).toHaveLength(3);
  expect(play.session.stageTime).toBe(10);
  play.dispose();
});
