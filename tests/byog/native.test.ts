import { nextPresentation } from "../../src/engine/render/cadence";
import { expect, test } from "vite-plus/test";
import {
  directSoundDb,
  scriptGain,
  channelGain,
  adjacentVolume,
  fadeVolume,
} from "../../src/engine/core/sound";
import { GameSession } from "../../src/engine/core/session";
import { schedule } from "../../src/engine/core/native";
import type { Manifest } from "../../src/engine/core/media";
import type { Scenario } from "../../src/engine/core/flow";
test("native mixer, integer fades and next voice slot", () => {
  expect([0, 1, 128, 255, 256].map((v) => directSoundDb(v))).toEqual([-10000, -4813, -598, 0, 3]);
  expect(scriptGain(256, 0)).toBe(0);
  expect(channelGain(255, "voice")).toBe(10 ** (-478 / 2000));
  expect(channelGain(256, "voice")).toBe(10 ** (-472 / 2000));
  expect(channelGain(40, "se")).toBe(10 ** (-2089 / 2000));
  expect(fadeVolume(255, 80, 30, 60)).toBe(167);
  expect(fadeVolume(40, 0, 120, 120)).toBe(0);
  expect(adjacentVolume(-1, 98, 98, 80, 0)).toEqual({ saved: 0, target: undefined });
  expect(adjacentVolume(0, 98, 98, 80, 0)).toEqual({ saved: 80, target: 1 });
  expect(adjacentVolume(1, 98, 98, 1, 80)).toEqual({ saved: 80, target: 1 });
  expect(adjacentVolume(1, 4, 98, 1, 80)).toEqual({ saved: 0, target: 80 });
});
const banks = { zh: ",名字,对白,1. 选择", ja: ",名前,台詞,1. 選択" };
function session(program: Scenario, dual = true, lang: "zh" | "ja" = "zh") {
  return new GameSession({
    manifest: {
      icScenes: ["1001"],
      lang,
      locales: dual ? { zh: "zh", ja: "ja" } : { ja: "ja" },
    } as Manifest,
    loadScene: (id) => ({ id, program, txt: banks[lang], banks: dual ? banks : undefined }),
  });
}
test("native update gate, noninterruptible Wait, Wait2 and absolute timer", async () => {
  expect(schedule(15, 16).update).toBe(false);
  expect(schedule(16, 16).deadline).toBe(32);
  expect(schedule(135, 16).debt).toBe(6);
  expect(schedule(136, 135, 1).present).toBe(false);
  const g = session({
    entry: { 0: 0 },
    ops: [
      { t: "effect", rec: { ev: "wait", frames: 3, interruptible: false } },
      { t: "line", token: 2 },
    ],
    visuals: {
      0: [{ ev: "clock" }],
      1: [
        { ev: "timedWait", frames: 2 },
        { ev: "sync", ms: 140 },
      ],
    },
  });
  await g.start("2001");
  g.dispatch({ type: "advance" });
  g.tick(59);
  expect(g.wait?.step.updates).toBe(3);
  g.tick(1);
  expect(g.wait?.step.updates).toBe(2);
  g.tick(40);
  expect(g.wait?.step.sync).toBe(true);
  g.tick(39);
  expect(g.line).toBeNull();
  g.tick(1);
  expect(g.line?.text).toBe("对白");
});
test.each([
  { dual: true, lang: "zh" },
  { dual: true, lang: "ja" },
  { dual: false, lang: "ja" },
] as const)("live locale, history and choices (dual=$dual, lang=$lang)", async ({ dual, lang }) => {
  const g = session(
    {
      entry: { 0: 0 },
      ops: [
        { t: "speaker", token: 1 },
        { t: "line", token: 2 },
        { t: "choice", options: [{ token: 3, lock: 0, flag: 99 }] },
      ],
    },
    dual,
    lang,
  );
  await g.start("2001");
  expect(g.line?.text).toBe(lang === "zh" ? "对白" : "台詞");
  const runner = g.runner;
  g.setLocale("ja");
  expect(g.line).toMatchObject({ text: "台詞", speaker: "名前" });
  expect(g.log[0].text).toBe("台詞");
  expect(g.runner).toBe(runner);
  g.tick(500);
  g.dispatch({ type: "advance" });
  expect(g.choices[0].text).toBe("選択");
  g.setLocale("zh");
  expect(g.choices[0].text).toBe(dual ? "选择" : "選択");
  expect(g.log[0].text).toBe(dual ? "对白" : "台詞");
});

test("a scheduled background voice must render before its timer starts", async () => {
  let pending = true;
  const g = new GameSession({
    manifest: { icScenes: [] } as unknown as Manifest,
    voicePending: (ch) => ch === 1 && pending,
    loadScene: (id) => ({
      id,
      txt: banks.zh,
      program: {
        entry: { 0: 0 },
        ops: [
          { t: "effect", rec: { ev: "voice", ch: 1, clip: "root/v00001" } },
          { t: "line", token: 2 },
        ],
        visuals: { 1: [{ ev: "clock" }, { ev: "timedWait", frames: 3 }, { ev: "sync", ms: 200 }] },
      },
    }),
  });
  await g.start("2001");
  g.tick(8200);
  expect(g.runner?.clockMs).toBe(0);
  expect(g.wait?.elapsed).toBe(0);
  pending = false;
  g.tick(199);
  expect(g.wait?.step.sync).toBe(true);
  g.tick(1);
  expect(g.line?.text).toBe("对白");
});

test("a looping voice holds the barrier until an allowed interruption", async () => {
  const g = new GameSession({
    manifest: { icScenes: [] } as unknown as Manifest,
    voiceBusy: () => true,
    loadScene: (id) => ({
      id,
      txt: banks.zh,
      program: {
        entry: { 0: 0 },
        ops: [
          { t: "effect", rec: { ev: "voice", ch: 1, loop: 1, clip: "root/v00001" } },
          { t: "effect", rec: { ev: "waitVoice", ch: 1, interruptible: true } },
          { t: "line", token: 2 },
        ],
      },
    }),
  });
  await g.start("2001");
  g.tick(5000);
  expect(g.sound.voice1?.loop).toBe(true);
  expect(g.line).toBeNull();
  g.dispatch({ type: "advance" });
  expect(g.sound.voice1).toBeUndefined();
  expect(g.line?.text).toBe("对白");
});

test("live skip polls a protected wait even when it begins during skip", async () => {
  const g = session({
    entry: { 0: 0 },
    ops: [
      { t: "line", token: 2 },
      { t: "effect", rec: { ev: "wait", frames: 3, interruptible: false } },
      { t: "line", token: 2 },
    ],
  });
  g.settings = { ...g.settings, skipUnread: true };
  await g.start("2001");
  g.dispatch({ type: "toggleSkip" });
  g.tick(160);
  expect(g.wait?.step.updates).toBe(3);
  g.tick(59);
  expect(g.line).toBeNull();
  g.tick(1);
  expect(g.line?.text).toBe("对白");
});

test.each([60, 120, 144, 240])("presentation cadence at %i Hz", (rate) => {
  let deadline = 0;
  const frames = [];
  for (let i = 0; i < rate * 5; i++) {
    const next = nextPresentation((i * 1000) / rate, deadline);
    if (next === undefined) continue;
    deadline = next;
    frames.push(i);
  }
  expect(frames).toHaveLength(300);
  for (const [index, sample] of frames.entries())
    expect(Math.abs(sample - (index * rate) / 60)).toBeLessThan(1);
  expect(nextPresentation(10000, deadline)).toBeCloseTo(10000 + 1000 / 60);
});

test("a static line sleeps until the next auto deadline or input", async () => {
  const g = session({
    entry: { 0: 0 },
    ops: [
      { t: "line", token: 2 },
      { t: "line", token: 1 },
    ],
  });
  await g.start("2001");
  expect(g.nextTickMs).toBe(0);
  g.tick(1500);
  expect(g.nextTickMs).toBe(Infinity);
  g.dispatch({ type: "toggleAuto" });
  expect(g.nextTickMs).toBe(g.settings.autoDelay);
  g.tick(g.nextTickMs);
  expect(g.runner?.idx).toBe(1);
  expect(g.nextTickMs).toBe(0);
});
