import { afterEach, expect, test, vi } from "vite-plus/test";
import { newRoute } from "../src/engine/core/flow";
import { cursorAt, type SaveBlob } from "../src/engine/core/save";
import { GameSession } from "../src/engine/core/session";
import {
  playEvents,
  scriptGain,
  type Playback,
  type SoundPart,
  type SoundState,
} from "../src/engine/core/sound";
import { AudioManager, audio } from "../src/platforms/web/audio/audio";
import { captureSound, restoreSound } from "../src/platforms/web/audio/sound";
import { advance, loadScene, manifest, session } from "./helpers/headlessHarness";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function recorder() {
  const stops: [string, number | undefined][] = [];
  const levels: [string, number, number][] = [];
  const sePlays: [string, number | undefined, boolean, number, number][] = [];
  const voicePlays: [string, number, boolean, number][] = [];
  const together: SoundPart[][] = [];
  const playback: Playback = {
    playTogether(parts) {
      together.push(parts);
    },
    playBgm() {},
    playVoice(url, ch, loop, vol) {
      voicePlays.push([url, ch, loop, vol]);
    },
    playSe(url, ch, loop, vol, ms) {
      sePlays.push([url, ch, loop, vol, ms]);
    },
    prepareSe() {},
    stop(key, ms) {
      stops.push([key, ms]);
    },
    level(key, vol, ms) {
      levels.push([key, vol, ms]);
    },
  };
  return { playback, stops, levels, sePlays, voicePlays, together };
}

function stopAt(scene: string, idx: number, extra: Partial<SaveBlob> = {}): SaveBlob {
  const { program } = loadScene(scene);
  return {
    version: 1,
    scene,
    scope: "root",
    idx,
    cursor: cursorAt(program.ops[idx]),
    route: newRoute(),
    speaker: 0,
    sprites: {},
    bg: null,
    filter: null,
    label: "",
    at: "2026-01-01T00:00:00.000Z",
    ...extra,
  };
}

test("1002:407-408 skip before waitSe(2) stops SE 9764; click/skip inside waitSe/waitVoice stops cleanly while natural completion does not", async () => {
  const rec = recorder();
  const game = session({ playback: rec.playback, effectBusy: (ch) => ch === 2 }, { skipUnread: true });
  await game.start(
    "1002",
    stopAt("1002", 407, {
      sound: { se2: { url: "assets/audio/se/ic/se00811.ogg", loop: false, vol: 1 } },
    }),
  );
  expect(game.sound.se2?.url).toBe("assets/audio/se/ic/se00811.ogg");
  game.dispatch({ type: "toggleSkip" });
  game.tick(160);
  expect(game.runner?.idx).toBe(408);
  expect(rec.stops).toContainEqual(["se2", 0]);
  expect(game.sound.se2).toBeUndefined();

  const program = {
    entry: { 0: 0 },
    ops: [
      { t: "effect" as const, rec: { ev: "seCh", ch: 2, id: 9764, fade: 0, loop: 0, vol: 255, mode: 0 } },
      {
        t: "effect" as const,
        rec: { ev: "voice", chr: 0, id: 112, group: -1, loop: 0, ch: 0, vol: 256, clip: "ic/v00112" },
      },
      { t: "effect" as const, rec: { ev: "waitVoice", ch: 0 } },
      { t: "line" as const, token: 1 },
    ],
    audioBefore: { 1: [{ ev: "waitSe", ch: 2 }] },
  };
  for (const mode of ["finish", "advance", "skip"] as const) {
    let seBusy = true;
    let vBusy = true;
    const r = recorder();
    const g = new GameSession(
      {
        manifest,
        loadScene: (id) => ({ id, txt: ",done", program }),
        playback: r.playback,
        effectBusy: (ch) => seBusy && ch === 2,
        voiceBusy: (ch) => vBusy && ch === 0,
      },
      { textSpeed: 24, timedDialogue: true, skipUnread: true, autoDelay: 1400 },
    );
    await g.start("1002");
    expect(g.wait?.step.se).toBe(2);
    if (mode === "finish") {
      seBusy = false;
      g.tick(16);
      expect(r.stops).toEqual([]);
      expect(g.wait?.step.channel).toBe(0);
      vBusy = false;
      g.tick(16);
      expect(r.stops).toEqual([]);
      expect(g.sound.voice0).toBeUndefined();
    } else if (mode === "advance") {
      g.dispatch({ type: "advance" });
      expect(r.stops).toEqual([["se2", 120]]);
      expect(g.wait?.step.channel).toBe(0);
      g.dispatch({ type: "advance" });
      expect(r.stops).toEqual([
        ["se2", 120],
        ["voice0", 120],
      ]);
    } else {
      g.dispatch({ type: "toggleSkip" });
      g.tick(0);
      expect(r.stops).toContainEqual(["se2", 0]);
    }
    expect(g.line?.text).toBe("done");
  }
});

function mockAudio() {
  const sources: { onended: (() => void) | null }[] = [];
  const contexts: MockAudioContext[] = [];
  const starts: number[] = [];
  class MockAudioContext extends EventTarget {
    constructor() {
      super();
      contexts.push(this);
    }
    currentTime = 1;
    state: AudioContextState = "running";
    createGain() {
      return {
        connect() {},
        disconnect() {},
        gain: {
          value: 1,
          cancelScheduledValues() {},
          setValueAtTime(value: number) {
            this.value = value;
          },
          linearRampToValueAtTime() {},
        },
      };
    }
    createBufferSource() {
      const node = {
        buffer: null,
        loop: false,
        onended: null as (() => void) | null,
        connect() {},
        disconnect() {},
        stop() {},
        start(when: number) {
          starts.push(when);
        },
      };
      sources.push(node);
      return node;
    }
    async decodeAudioData() {
      return { length: 48000, numberOfChannels: 1, duration: 1 } as AudioBuffer;
    }
  }

  vi.stubGlobal("window", {
    AudioContext: MockAudioContext,
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms).unref(),
  });
  return { sources, starts, context: () => contexts[0], MockAudioContext };
}

async function idleAudio() {
  vi.useFakeTimers();
  const { MockAudioContext, context, starts, sources } = mockAudio();
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(4)));
  const resume = vi.fn(() => new Promise<void>(() => {}));
  Object.assign(MockAudioContext.prototype, {
    async suspend(this: InstanceType<typeof MockAudioContext>) {
      this.state = "suspended";
      this.dispatchEvent(new Event("statechange"));
    },
    resume,
  });
  const manager = new AudioManager();
  manager.unlock();
  await vi.advanceTimersByTimeAsync(1000);
  const ctx = context();
  expect(ctx.state).toBe("suspended");
  expect(manager.facts().running).toBe(false);
  return { ctx, manager, resume, starts, sources };
}

test.each(["voice", "se"])("idle wake keeps the %s barrier through decode and playback", async (bus) => {
  const { ctx, manager, sources } = await idleAudio();
  const voice = bus === "voice";
  const game = new GameSession({
    manifest,
    voiceBusy: (ch) => manager.voiceBusy(ch),
    effectBusy: (ch) => manager.effectBusy(ch),
    loadScene: (id) => ({
      id,
      txt: ",done",
      program: {
        entry: { 0: 0 },
        ops: voice
          ? [
              { t: "effect", rec: { ev: "waitVoice", ch: 1 } },
              { t: "line", token: 1 },
            ]
          : [{ t: "line", token: 1 }],
        audioBefore: voice ? undefined : { 0: [{ ev: "waitSe", ch: 1 }] },
      },
    }),
  });
  const cue = voice ? manager.playVoice("mock.ogg", 1) : manager.playSe("mock.ogg", 1);
  expect(voice ? manager.voicePending(1) : manager.effectPending(1)).toBe(true);
  await game.start("1002");
  game.tick(16);
  expect(game.wait).toBeTruthy();
  await cue;
  game.tick(16);
  expect(game.wait).toBeTruthy();
  ctx.state = "running";
  ctx.dispatchEvent(new Event("statechange"));
  sources[0].onended?.();
  game.tick(16);
  expect(game.line?.text).toBe("done");
  ctx.state = "suspended";
  expect(manager.facts().running).toBe(false);
});

test("idle concert waits for both stems before sharing a start time", async () => {
  const { ctx, manager, starts, resume } = await idleAudio();
  const cue = manager.playTogether(
    [1, 2].map((ch) => ({
      url: ch + ".ogg",
      ch,
      concert: true,
      loop: false,
      vol: 1,
      fadeMs: 0,
    })),
  );
  expect(resume).toHaveBeenCalledTimes(1);
  expect(manager.waitingForConcert).toBe(true);
  ctx.currentTime = 2;
  await cue;
  expect(starts).toEqual([2.02, 2.02]);
});

test.each(["timeout", "rejection"])("idle wake releases on %s", async (failure) => {
  const { manager, resume } = await idleAudio();
  if (failure === "rejection") resume.mockRejectedValueOnce(new Error("unavailable"));
  manager.resume();
  expect(manager.facts().running).toBe(true);
  await vi.advanceTimersByTimeAsync(failure === "timeout" ? 500 : 0);
  expect(manager.facts().running).toBe(false);
});

test.each(["voice", "se"])(
  "%s startup only holds running audible playback until the first sample or deadline",
  async (bus) => {
    const { context } = mockAudio();
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array(4)));
    const manager = new AudioManager();
    manager.unlock();
    const ctx = context();
    ctx.currentTime = 0;
    ctx.state = "suspended";
    if (bus === "voice") await manager.playVoice("mock.ogg", 1);
    else await manager.playSe("assets/audio/se/ic/se00809.ogg", 1);
    const held = () => [
      manager.facts().channels[0].awaitingRender,
      manager.holds().startupPending,
      bus === "voice" ? manager.voicePending(1) : manager.effectPending(1),
      bus === "voice" ? manager.voiceBusy(1) : manager.effectBusy(1),
    ];
    expect(held()).toEqual([false, false, false, false]);
    ctx.state = "running";
    if (bus === "voice") manager.volumes.voice = 0;
    else manager.volumes.se = 0;
    expect(held()).toEqual([false, false, false, false]);
    now.mockReturnValue(5000);
    manager.volumes.voice = manager.volumes.se = 1;
    expect(held()).toEqual([true, true, true, true]);
    now.mockReturnValue(5600);
    expect(held()).toEqual([false, false, false, false]);
    ctx.currentTime = 0.003;
    expect(held()).toEqual([false, false, false, true]);
  },
);

test("the first audio quantum releases the startup hold immediately", async () => {
  const { context } = mockAudio();
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(4)));
  const manager = new AudioManager();
  manager.unlock();
  context().currentTime = 0;
  await manager.playSe("assets/audio/se/ic/se00809.ogg", 1);
  expect(manager.holds().startupPending).toBe(true);
  context().currentTime = 0.003;
  expect(manager.holds().startupPending).toBe(false);
  expect(manager.effectPending(1)).toBe(false);
});

test("AudioManager.effectBusy and effectPending track per-channel fetch/decode and playback", async () => {
  const { sources } = mockAudio();
  let resolveFetch!: (response: Response) => void;
  const gate = new Promise<Response>((resolve) => {
    resolveFetch = resolve;
  });
  vi.stubGlobal("fetch", () => gate);

  const manager = new AudioManager();
  const pending = manager.playSe("assets/audio/se/ic/se00809.ogg", 1, false, 1, 0);

  expect(manager.effectBusy(1)).toBe(true);
  expect(manager.effectPending(1)).toBe(true);
  expect(manager.effectPending(2)).toBe(false);

  resolveFetch(new Response(new Uint8Array([0, 0, 0, 0]), { status: 200 }));
  await pending;

  expect(manager.effectPending(1)).toBe(false);
  expect(manager.effectBusy(1)).toBe(true);

  sources[0].onended?.();
  expect(manager.effectBusy(1)).toBe(false);
});

test("1008:749-754 slow crowd SE 3020 does not stall or shift the established 9779 concert clock", async () => {
  const { program } = loadScene("1008");
  const prevLine = program.ops.findIndex((o, i) => i < 749 && o.t === "line" && i >= 740);
  const rec = recorder();
  const game = session({
    playback: rec.playback,
    effectPending: (ch) => ch === 0,
  });
  await game.start("1008", stopAt("1008", prevLine));
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  while (game.runner!.idx < 750) {
    if (game.wait) game.tick(game.wait.step.ms - game.wait.elapsed);
    else {
      game.dispatch({ type: "advance" });
      game.dispatch({ type: "advance" });
    }
  }
  expect(game.sound.se2?.url).toContain("se00826.ogg");
  expect(game.wait?.pause).toBe(true);
  expect(game.wait?.pendingSe).toBeUndefined();
  const frame = {
    paused: false,
    readingBlocked: false,
    ensemblePending: false,
    concertPending: false,
    animateLayers: true,
  };
  for (let i = 0; i < 10; i++) game.tick(100, frame);
  expect(game.runner?.idx).toBe(753);
  expect(game.sound.se0?.url).toContain("se00308.ogg");
  expect(game.wait?.pause).toBe(true);
  expect(game.wait?.pendingSe).toBeUndefined();
  for (let i = 0; i < 10; i++) game.tick(100, frame);
  expect(game.runner?.idx).toBe(755);
  expect(game.runner?.clockMs).toBe(0);
});

test("2031:1366-1369 one stalled SE consumes the 4.5s decode allowance at most once across consecutive waits", async () => {
  const { program } = loadScene("2031");
  let prevLine = 1363;
  while (program.ops[prevLine]?.t !== "line") prevLine--;
  const game = session({ effectPending: (ch) => ch === 2 });
  await game.start("2031", stopAt("2031", prevLine));
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  while (game.runner!.idx < 1368) game.tick(game.wait!.step.ms - game.wait!.elapsed);
  expect(game.wait?.pendingSe).toEqual([2]);
  game.tick(4500);
  expect(game.wait?.elapsed).toBe(0);
  expect(game.wait?.pendingSe).toBeUndefined();
  expect(game.wait?.pendingMs).toBeUndefined();
  game.tick(3600);
  expect(game.runner?.idx).toBe(1369);
  expect(game.wait?.pendingSe).toBeUndefined();
  game.tick(3600);
  expect(game.runner?.idx).toBe(1370);
  expect(game.wait?.pendingSe).toBeUndefined();
  game.tick(7200);
  expect(game.runner?.idx).toBe(1371);
  expect(game.line).not.toBeNull();
});

test("3012:1357-1365 initial decode hold keeps newly established clock aligned even on long browser frames", async () => {
  const frame = {
    paused: false,
    readingBlocked: false,
    ensemblePending: false,
    concertPending: false,
    animateLayers: false,
  };
  let pending = true;
  const game = session({ effectPending: (ch) => pending && ch === 0 });
  await game.start("3012", stopAt("3012", 1352));
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  while (game.runner!.idx < 1359) game.tick(game.wait!.step.ms - game.wait!.elapsed);
  expect(game.wait?.pendingSe).toEqual([0]);
  expect(game.wait?.step.clockHold).toBe(true);
  game.tick(750, frame);
  expect(game.wait?.elapsed).toBe(0);
  expect(game.runner?.clockMs).toBe(0);
  game.tick(450, frame);
  expect(game.wait?.elapsed).toBe(0);
  expect(game.runner?.clockMs).toBe(0);
  pending = false;
  game.tick(0, frame);
  expect(game.wait?.pendingMs).toBeUndefined();
  game.tick(3600);
  expect(game.runner?.idx).toBe(1360);
  expect(game.runner?.clockMs).toBeCloseTo(3600, 3);

  const overflow = session({ effectPending: (ch) => ch === 0 });
  await overflow.start("3012", stopAt("3012", 1352));
  overflow.dispatch({ type: "advance" });
  overflow.dispatch({ type: "advance" });
  while (overflow.runner!.idx < 1359) overflow.tick(overflow.wait!.step.ms - overflow.wait!.elapsed);
  overflow.tick(4200, frame);
  expect(overflow.runner?.clockMs).toBe(0);
  overflow.tick(750, frame);
  expect(overflow.runner?.clockMs).toBe(450);
  expect(overflow.wait?.elapsed).toBe(100);
});

test("voice and voiceVol use script gain once, including save and restore", () => {
  const rec = recorder();
  const state: SoundState = {};
  const clip = "root/v00406";
  const url = "assets/audio/voice/" + clip + ".ogg";
  for (const vol of [255, 256, 128]) {
    playEvents(manifest, "root", state, [{ ev: "voice", clip, ch: 2, vol }], false, rec.playback);
    const gain = scriptGain(vol);
    expect(rec.voicePlays.pop()).toEqual([url, 2, false, gain]);
    expect(state.voice2?.vol).toBe(gain);
  }
  const gain = scriptGain(80);
  playEvents(manifest, "root", state, loadScene("2001").program.audioBefore![60], false, rec.playback);
  expect(rec.levels).toEqual([["voice2", gain, 1200]]);
  const position = { part: 0 as const, seconds: 31 };
  vi.spyOn(audio, "position").mockReturnValue(position);
  vi.spyOn(audio, "stopAll").mockImplementation(() => {});
  const play = vi.spyOn(audio, "playVoice").mockResolvedValue(undefined);
  const restored = restoreSound(JSON.parse(JSON.stringify(captureSound(state))));
  expect(play).toHaveBeenCalledWith(url, 2, false, gain, position);
  expect(restored.voice2?.vol).toBe(gain);
});

test.each(["normal", "click", "restore"])(
  "2001 background voices stop after their sync barriers during %s",
  async (mode) => {
    const rec = recorder();
    const game = session({ playback: rec.playback }, { skipUnread: true });
    await game.start("2001");
    const barriers: number[] = [];
    const restored: number[] = [];
    for (let n = 0; n < 150 && game.runner!.idx < 73; n++) {
      const idx = game.runner!.idx;
      if (game.wait?.step.sync && (idx === 46 || idx === 69)) {
        const key = idx === 46 ? "voice1" : "voice2";
        expect(game.sound[key]?.vol).toBe(1);
        expect(rec.stops.some(([k]) => k === key)).toBe(false);
        barriers.push(game.wait.deadline);
      }
      if (mode === "restore" && game.line && (idx === 35 || idx === 63)) {
        const save = game.captureSave()!;
        await game.restoreSave(JSON.parse(JSON.stringify(save)));
        expect(game.sound[idx === 35 ? "voice1" : "voice2"]?.vol).toBe(idx === 35 ? 1 : scriptGain(80));
        restored.push(idx);
      }
      if (mode === "click" && game.wait) game.dispatch({ type: "advance" });
      else advance(game);
    }
    expect(game.runner?.idx).toBe(73);
    expect(barriers).toEqual([37000, 57000]);
    if (mode === "restore") expect(restored).toEqual([35, 63]);
    expect(rec.levels.filter(([key]) => key === "voice2")).toEqual([
      ["voice2", scriptGain(80), 1200],
      ["voice2", 1, 1200],
    ]);
    expect(rec.stops.filter(([key]) => key === "voice1" || key === "voice2")).toEqual([
      ["voice1", 1800],
      ["voice2", 2400],
    ]);
    expect(game.sound.voice1).toBeUndefined();
    expect(game.sound.voice2).toBeUndefined();
  },
);

test.each([46, 69])("2001 skip at sync %i cuts the active background channel immediately", async (idx) => {
  const rec = recorder();
  const game = session({ playback: rec.playback }, { skipUnread: true });
  await game.start("2001");
  for (let n = 0; n < 150 && !(game.wait?.step.sync && game.runner!.idx === idx); n++) advance(game);
  const key = idx === 46 ? "voice1" : "voice2";
  expect(game.wait?.step.sync).toBe(true);
  expect(game.runner?.idx).toBe(idx);
  expect(game.sound[key]).toBeDefined();
  game.dispatch({ type: "toggleSkip" });
  game.tick(0);
  expect(rec.stops).toContainEqual([key, 0]);
  expect(game.sound.voice1).toBeUndefined();
  expect(game.sound.voice2).toBeUndefined();
});

test("2001:70-73 immediate clock -> sync propagates pendingSe and clockHold", async () => {
  const { program } = loadScene("2001");
  let prevLine = 69;
  while (program.ops[prevLine]?.t !== "line") prevLine--;
  let pending = true;
  const game = session({ effectPending: (ch) => pending && ch === 3 });
  await game.start("2001", stopAt("2001", prevLine));
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  while (game.runner!.idx < 71 || !game.wait?.step.sync) {
    if (game.wait) game.tick(game.wait.step.ms - game.wait.elapsed);
    else {
      game.dispatch({ type: "advance" });
      game.dispatch({ type: "advance" });
    }
  }
  expect(game.wait?.step.sync).toBe(true);
  expect(game.wait?.pendingSe).toEqual([3]);
  expect(game.wait?.step.clockHold).toBe(true);
  game.tick(1000);
  expect(game.runner?.clockMs).toBe(0);
  pending = false;
  game.tick(23200);
  expect(game.runner?.idx).toBe(73);
});

test("2015:754-756 post-clock SE wait still gets bounded decode hold", async () => {
  let pending = true;
  const game = session({ effectPending: (ch) => pending && ch === 0 });
  await game.start("2015", stopAt("2015", 753, { clockMs: 12000 }));
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  expect(game.runner?.idx).toBe(756);
  expect(game.wait?.pendingSe).toEqual([0]);
  expect(game.wait?.step.clockHold).toBeUndefined();
  game.tick(500);
  expect(game.wait?.elapsed).toBe(0);
  pending = false;
  game.tick(200);
  expect(game.runner?.idx).toBe(758);
});

test("3209:1190-1193 delayed synchronized ensemble timedWait pauses cleanly for its channels", async () => {
  const { program } = loadScene("3209");
  let prevLine = 1187;
  while (program.ops[prevLine]?.t !== "line") prevLine--;
  const pending = new Set([1, 2]);
  const rec = recorder();
  const game = session({
    playback: rec.playback,
    effectPending: (ch) => pending.has(ch),
  });
  await game.start("3209", stopAt("3209", prevLine));
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  while (game.runner!.idx < 1192) game.tick(100);
  expect(game.wait?.pendingSe).toEqual([1, 2]);
  expect(rec.together[rec.together.length - 1]?.map((p) => p.ch)).toEqual([1, 2]);
  game.tick(1000);
  expect(game.wait?.elapsed).toBe(0);
  pending.delete(1);
  game.tick(500);
  expect(game.wait?.elapsed).toBe(0);
  pending.delete(2);
  game.tick(17400);
  expect(game.runner?.idx).toBe(1195);
  expect(rec.stops).toContainEqual(["se1", 600]);
  expect(rec.stops).toContainEqual(["se2", 600]);
});

test("1002:1520-1524 suspended waitVoice barrier discards queued non-looping voice without leaving it pending", async () => {
  const rec = recorder();
  const game = session({
    playback: rec.playback,
    voiceBusy: () => false,
    channelActive: (key) => key === "voice0",
  });
  await game.start(
    "1002",
    stopAt("1002", 1521, {
      sound: { voice0: { url: "assets/audio/voice/ic/v00353.ogg", loop: false, vol: 1 } },
    }),
  );
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  expect(game.wait?.step.channel).toBe(0);
  game.tick(16);
  expect(rec.stops).toEqual([["voice0", 0]]);
  expect(game.sound.voice0).toBeUndefined();
  expect(game.runner?.idx).toBe(1524);
});

test("1007:129-135 pending voice survives entry into explicit waitVoice(0) and click cancels it", async () => {
  let left = 0;
  let busy = true;
  const rec = recorder();
  const game = session({
    playback: rec.playback,
    leaveVoice: () => {
      left++;
    },
    voiceBusy: (ch) => busy && ch === 0,
  });
  await game.start(
    "1007",
    stopAt("1007", 130, {
      sound: { voice0: { url: "assets/audio/voice/ic/v03067.ogg", loop: false, vol: 1 } },
    }),
  );
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "advance" });
  expect(left).toBe(0);
  expect(game.wait?.step.channel).toBe(0);
  expect(game.sound.voice0?.url).toBe("assets/audio/voice/ic/v03067.ogg");
  game.dispatch({ type: "advance" });
  expect(rec.stops).toEqual([["voice0", 120]]);
  expect(game.runner?.idx).toBe(134);
  expect(game.sound.voice0?.url).toBe("assets/audio/voice/ic/v03068.ogg");
  busy = false;
});

test("1008:783-785 Auto mode respects absolute lyric deadlines via demoReady()", async () => {
  const game = session(
    { voicePlaying: () => true },
    { textSpeed: 100, timedDialogue: true, autoDelay: 1400 },
  );
  await game.start(
    "1008",
    stopAt("1008", 784, {
      clockMs: 63010,
      sound: { voice0: { url: "assets/audio/voice/ic/v04275.ogg", loop: false, vol: 1 } },
    }),
  );
  game.dispatch({ type: "toggleAuto" });
  expect(game.runner?.pacing).toBe("clock");
  expect(game.runner?.dialogueDeadline).toBe(69850);
  game.tick(6840);
  expect(game.runner?.idx).toBe(785);
});

test("scriptGain + 1002:945-951 crossfade and non-unity bgmVol captureSound -> JSON -> restoreSound round-trip without double-scaling", () => {
  expect(scriptGain(0)).toBe(0);
  expect(scriptGain(255)).toBe(1);
  expect(scriptGain(256)).toBe(10 ** (3 / 2000));
  expect(scriptGain(128)).toBeCloseTo(10 ** (-598 / 2000), 6);
  expect(scriptGain(40)).toBeGreaterThan(0.03);

  const { program } = loadScene("1002");
  const rec = recorder();
  const state: SoundState = {
    bgm: { url: "assets/audio/bgm/ic/bgm00004.ogg", loop: true, vol: 1 },
    se2: { url: "assets/audio/se/ic/se00752.ogg", loop: true, vol: scriptGain(120) },
    se3: { url: "assets/audio/se/ic/se00751.ogg", loop: true, vol: 1 },
  };
  playEvents(manifest, "ic", state, [{ ev: "bgmVol", vol: 40, fade: 60 }], false, rec.playback);
  expect(state.bgm?.vol).toBeCloseTo(scriptGain(40), 6);
  playEvents(manifest, "ic", state, program.audioBefore![945], false, rec.playback);
  expect(state.se2?.vol).toBe(1);
  expect(state.se3?.vol).toBeCloseTo(scriptGain(120), 6);
  playEvents(manifest, "ic", state, program.audioBefore![951], false, rec.playback);
  expect(state.se2?.vol).toBeCloseTo(scriptGain(120), 6);
  expect(state.se3?.vol).toBe(1);

  vi.spyOn(audio, "position").mockImplementation((key) =>
    key === "bgm" ? { part: 0, seconds: 12.5 } : { part: 0, seconds: 4.25 },
  );
  const captured = JSON.parse(JSON.stringify(captureSound(state))) as SoundState;

  const playBgm = vi.spyOn(audio, "playBgm").mockImplementation(() => undefined);
  const playTogether = vi.spyOn(audio, "playTogether").mockImplementation(() => undefined);
  vi.spyOn(audio, "stopAll").mockImplementation(() => undefined);

  const restored = restoreSound(captured);
  expect(playBgm).toHaveBeenCalledWith(state.bgm!.url, 0, undefined, true, state.bgm!.vol, {
    part: 0,
    seconds: 12.5,
  });
  expect(playTogether).toHaveBeenCalledTimes(1);
  const parts = playTogether.mock.calls[0][0];
  expect(parts.find((p) => p.ch === 2)?.vol).toBe(state.se2!.vol);
  expect(parts.find((p) => p.ch === 3)?.vol).toBe(1);
  expect(restored.bgm?.vol).toBe(state.bgm!.vol);
  expect(restored.se2?.vol).toBe(state.se2!.vol);
});

test("2001 keeps both first media waits intact while Chromium is opening its output device", async () => {
  let started = false;
  const game = session({ voiceStarted: (ch) => ch === 1 && started });
  await game.start("2001");
  const frame = {
    paused: false,
    readingBlocked: false,
    ensemblePending: false,
    concertPending: false,
    animateLayers: true,
    startupPending: true,
  };
  for (let i = 0; i < 50 && game.runner!.idx < 31; i++) advance(game);
  expect(game.runner!.idx).toBe(31);
  game.tick(200, frame);
  expect(game.wait?.elapsed).toBe(0);
  for (let i = 0; i < 120; i++) game.tick(22, { ...frame, startupPending: false });
  expect(game.runner!.idx).toBe(32);
  // While autoplay is blocked the script advances. If the queued voice
  // starts mid-wait, the next cue is timed from its first rendered sample.
  frame.startupPending = false;
  for (let i = 0; i < 300; i++) game.tick(22, frame);
  expect(game.runner!.clockMs).toBe(6600);
  started = true;
  game.tick(0, frame);
  expect(game.runner!.clockMs).toBe(0);
  for (let i = 0; i < 1499; i++) game.tick(22, frame);
  expect(game.sound.voice0).toBeUndefined();
  game.tick(22, frame);
  expect(game.sound.voice0?.url).toContain("v00082");
  expect(game.runner!.clockMs).toBe(33000);
});
