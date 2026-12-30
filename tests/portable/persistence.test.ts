import { test, expect } from "vite-plus/test";
import { GameSession, sessionProgress, type EncodedImage } from "../../src/engine";
import { setup, save, scenes, manifest, program, scene } from "./memory";

test("only quota can compact history and a failed overwrite restores checkpoints", () => {
  const point = { ...save, history: [{ speaker: null, text: "first", stop: save }] };
  for (const failure of ["quota", "denied", "unavailable", "io"] as const) {
    const { db, durable, events } = setup();
    durable.failure = failure;
    durable.failAt = 1;
    expect(db.writeSave(0, point)).toBe(failure === "quota");
    if (failure !== "quota") {
      expect(events).toEqual([]);
      expect(durable.writes).toBe(1);
      continue;
    }
    expect(db.readSave(0)?.history).toEqual([{ speaker: null, text: "first" }]);
    const before = new Map(durable.data);
    durable.failAt = durable.writes + 2;
    expect(db.writeSave(0, save)).toBe(false);
    expect(durable.data).toEqual(before);
  }
});
test("preview rejects a changed slot, and failure at each restore write rolls back", async () => {
  for (let fail = 1; fail <= 4; fail++) {
    const { db, durable, events } = setup();
    const raw = db.exportProfileSnapshot();
    db.writeSave(0, save);
    const before = new Map(durable.data);
    const preview = await db.previewProfile(raw, scenes);
    durable.failAt = durable.writes + fail;
    expect(preview.restore).toThrow();
    expect(durable.data).toEqual(before);
    expect(events).toEqual(["manual wa2.save.0"]);
  }
  const { db, durable } = setup();
  const preview = await db.previewProfile(db.exportProfileSnapshot(), scenes);
  db.writeSave(0, save);
  expect(preview.restore).toThrow();
  expect(durable.writes).toBe(1);
});
test("two tabs pause during replacement and retire old sessions even with identical flags", async () => {
  const { db, durable } = setup(),
    other = setup(durable).db;
  db.unlock([1]);
  const play = sessionProgress(db, manifest);
  const raw = other.exportProfileSnapshot();
  durable.set("wa2.profile-revision", "~pending");
  expect(play.ports.autosave!(save, false)).toBe(false);
  durable.remove("wa2.profile-revision");
  expect(db.progressSession()).toBe(0);
  (await other.previewProfile(raw, scenes)).restore();
  const count = durable.writes;
  play.ports.unlock!([2]);
  expect(play.ports.writeQuick!(save)).toBe(false);
  expect(() => play.ports.save!(1, save)).toThrow();
  expect(durable.writes).toBe(count);
  expect(db.gameFlags()).toEqual([1]);
});
test("suspending a stale tab clears its resume point after another tab imports", async () => {
  const { db, durable, tab } = setup();
  const other = setup(durable).db;
  const play = sessionProgress(db, manifest);
  play.suspend(() => save);
  expect(tab.get("wa2.resume")).not.toBeNull();
  (await other.previewProfile(other.exportProfileSnapshot(), scenes)).restore();
  let suspended = false;
  play.suspend(() => {
    suspended = true;
    return save;
  });
  expect(tab.get("wa2.resume")).toBeNull();
  expect(suspended).toBe(true);
});

test("disposing the previous replay keeps lifecycle writes blocked until its replacement exits", () => {
  const { db, durable, tab, lifecycle } = setup();
  durable.failAt = 1;
  db.unlock([4]); // Leave an unlock pending for the next storage event or pagehide.
  const first = sessionProgress(db, manifest, { replay: true });
  const next = sessionProgress(db, manifest, { replay: true });
  first.dispose();
  first.dispose();
  next.suspend(() => {
    throw new Error("Replay must not take a snapshot");
  });
  lifecycle.change(null);
  lifecycle.hide();
  expect([durable.writes, tab.writes]).toEqual([1, 0]);
  next.dispose();
  lifecycle.hide();
  expect(durable.get("wa2.flags")).toBe("[4]");
});

test("disposing the previous reader keeps its replacement bound to the original profile", async () => {
  const { db, durable } = setup();
  const other = setup(durable).db;
  const first = sessionProgress(db, manifest);
  const next = sessionProgress(db, manifest);
  first.dispose();
  durable.set("wa2.read.1001", "Ag==");
  expect(db.visitedScene(scene)).toBe(true);
  (await other.previewProfile(other.exportProfileSnapshot(), scenes)).restore();
  expect(db.visitedScene(scene)).toBe(false);
  next.dispose();
  expect(db.visitedScene(scene)).toBe(true);
});

test("delete, failed undo, occupied-slot recovery and a single post-commit notification", () => {
  const { db, durable, events, port } = setup();
  db.writeSave(0, save);
  db.deleteSave(0, save);
  const entry = db.deletedSaves()[0];
  durable.failAt = durable.writes + 2;
  expect(() => db.restoreDeleted(entry)).toThrow();
  expect(db.readSave(0)).toBeNull();
  expect(db.deletedSaves()).toEqual([entry]);
  db.writeSave(0, { ...save, label: "new" });
  events.length = 0;
  expect(db.restoreDeleted(entry)).toBe(1);
  expect(events).toEqual(["manual wa2.save.1"]);
  expect(db.readSave(1)).toEqual(save);
  expect(db.deletedSaves()).toEqual([]);
  port.changed = () => {
    throw new Error("observer");
  };
  expect(db.writeSave(2, save)).toBe(true);
});
test("out-of-order encodes cannot replace a newer thumbnail or cross revisions", async () => {
  const { db, durable, rows } = setup();
  let finish!: (image: EncodedImage) => void;
  const first = new Promise<EncodedImage>((resolve) => {
    finish = resolve;
  });
  const image: EncodedImage = { mime: "image/webp", bytes: new Uint8Array([2]) };
  db.writeSave(0, save);
  db.updateThumbnail(0, save.at, () => first);
  db.writeSave(0, { ...save, at: "later" });
  db.updateThumbnail(0, "later", async () => image);
  const result = db.loadThumbnail(0, "later");
  finish({ ...image, bytes: new Uint8Array([1]) });
  expect(await result).toEqual(image);
  expect(rows.get(0)?.at).toBe("later");
  durable.set("wa2.profile-revision", "next");
  expect(await db.loadThumbnail(0, "later")).toBeUndefined();
});
test("replay reads progress but cannot write even on hide or external changes", async () => {
  const { db, durable, tab, events, lifecycle } = setup();
  durable.data.set("wa2.read.1001", "Ag==");
  durable.failAt = 1;
  db.unlock([4]);
  durable.writes = 0;
  const replay = sessionProgress(db, manifest, { replay: true });
  const game = new GameSession({
    manifest,
    loadScene: (id) => ({ id, program, txt: ",first,second" }),
    ...replay.ports,
  });
  await game.start(scene);
  expect(replay.ports.flags!()).toEqual([4]);
  expect(replay.ports.hasRead!(game.runner!)).toBe(true);
  expect(replay.ports.singleScene).toBe(true);
  expect(Object.keys(replay.ports).sort()).toEqual(["flags", "hasRead", "singleScene"]);
  for (const type of ["quickLoad", "quickSave"] as const) expect(replay.allows({ type })).toBe(false);
  game.dispatch({ type: "advance" });
  replay.artwork("ic", "assets/bgs/ic/v100100.png");
  replay.suspend(() => game.suspend());
  lifecycle.change(null);
  lifecycle.hide();
  replay.dispose();
  expect([durable.writes, tab.writes, events.length]).toEqual([0, 0, 0]);
});

test("same-content replacement invalidates previews and throwing listeners do not undo a commit", async () => {
  const { db, events } = setup();
  const raw = db.exportProfileSnapshot();
  const old = await db.previewProfile(raw, scenes);
  db.subscribeInputPrefs(() => {
    throw new Error("view closed");
  });
  (await db.previewProfile(raw, scenes)).restore();
  expect(old.restore).toThrow();
  expect(events).toEqual(["import null"]);
});

test("an offset update cannot roll back a different autosave", () => {
  const { db, durable } = setup();
  const play = sessionProgress(db, manifest);
  const later = { ...save, at: "later" };
  db.writeAuto(later);
  const before = durable.writes;
  expect(play.ports.updateOffset!(save, save)).toBe(true);
  expect(durable.writes).toBe(before);
  expect(db.readAuto()).toEqual(later);
});

test("autosave deletion checks the full snapshot before clearing durable and tab resume", () => {
  const { db, durable, tab, events } = setup();
  db.writeAuto(save);
  db.rememberTab(save);
  expect(() => db.deleteAuto({ ...save, label: "stale" })).toThrow("存档已变更，请重新选择。");
  expect(db.readAuto()).toEqual(save);
  expect(tab.get("wa2.resume")).toBe(JSON.stringify(save));
  db.deleteAuto(save);
  expect(durable.get("wa2.save.auto")).toBeNull();
  expect(tab.get("wa2.resume")).toBeNull();
  expect(events).toEqual(["auto wa2.save.auto", "auto wa2.save.auto"]);
});

test("checkpoint deletion finds the exact snapshot after rotation and removes the empty key", () => {
  const { db, durable, events } = setup();
  db.writeCheckpoint(save);
  const next = { ...save, idx: 1 };
  db.writeCheckpoint(next);
  expect(() => db.deleteCheckpoint({ ...save, label: "stale" })).toThrow("存档已变更，请重新选择。");
  expect(db.checkpoints()).toEqual([next, save]);
  db.deleteCheckpoint(save);
  expect(db.checkpoints()).toEqual([next]);
  db.deleteCheckpoint(next);
  expect(durable.get("wa2.checkpoints")).toBeNull();
  expect(events).toEqual(Array(4).fill("auto wa2.checkpoints"));
});
