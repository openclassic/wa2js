import { test, expect, vi } from "vite-plus/test";
import { readFileSync } from "node:fs";
import { historyModel, type Manifest, type ReplayResult } from "../../src/engine";
import { referenceHost, settle } from "./referenceHost";
import { save } from "./memory";
const open = () => referenceHost((path) => readFileSync("asset-pack/data/" + path, "utf8"));

test("only the latest boot may publish, including after disposal", async () => {
  const { host, app, manifest } = open();
  let done!: (m: Manifest) => void;
  host.loadManifest = () =>
    new Promise((resolve) => {
      done = resolve;
    });
  const pending = app.boot();
  host.loadManifest = async () => manifest;
  await app.boot();
  done({ ...manifest, movies: {} });
  await pending;
  expect(app.root.read().manifest).toBe(manifest);
  app.dispose();
  const other = open();
  other.host.loadManifest = () =>
    new Promise((resolve) => {
      done = resolve;
    });
  const late = other.app.boot();
  other.app.dispose();
  done(manifest);
  await late;
  expect(other.app.root.read().screen).toBe("boot");
});

test("automatic startup, title fades, gallery intro/loop resume and one-level Back", async () => {
  const { app, db, events, frame } = open();
  db.saveStartup(true);
  await app.boot();
  const { read, send } = app.root;
  expect(read().screen).toBe("startup");
  expect(events.some((e) => e.startsWith("bgm "))).toBe(false);
  app.input("Escape");
  expect(events[events.length - 1]).toMatch(/bgm .* 1200/);
  const beforeGallery = events.slice();
  send({ type: "open", name: "gallery" });
  expect(events).toEqual(beforeGallery);
  const gallery = app.gallery!;
  gallery.send({ type: "category", id: "music" });
  const track = gallery.read().music.find((t) => t.tail)!;
  gallery.send({ type: "music", id: track.id });
  expect(events.slice(beforeGallery.length)).toEqual(["bgm " + track.url + " 0"]);
  expect(gallery.read().clock?.position.part).toBe(0);
  frame(3200);
  gallery.send({ type: "tick" });
  expect(gallery.read().clock?.position.part).toBe(1);
  gallery.send({ type: "toggle" });
  const paused = gallery.read().clock;
  frame(10000);
  gallery.send({ type: "tick" });
  expect(gallery.read().clock).toBe(paused);
  gallery.send({ type: "toggle" });
  expect(gallery.read().clock).toEqual(paused);
  gallery.send({ type: "search", text: "001" });
  app.input("Escape");
  expect(read().overlay).toBe("gallery");
  app.input("Escape");
  expect(read().overlay).toBeNull();
  expect(events[events.length - 1]).toMatch(/bgm .* 1200/);
  send({ type: "newGame" });
  await settle();
  app.finishVideo(app.play!.read().movie!.key);
  app.input("Escape");
  expect(app.play!.read().panel).toBe("menu");
  send({ type: "open", name: "settings" });
  app.input("Escape");
  expect(app.play!.read().panel).toBe("menu");
  app.input("Escape");
  expect(app.play!.read().panel).toBeNull();
  app.dispose();
});

test("Title keeps playing while browsing and yields only to Gallery playback", async () => {
  const { app, host, events } = open();
  await app.boot();
  const { send } = app.root;
  const current = () => host.audio.facts().channels.find((c) => c.key === "bgm")?.url;
  const title = current();
  expect(title).toMatch(/bgm00052\.ogg$/);
  const initial = events.slice();
  send({ type: "open", name: "gallery" });
  const gallery = app.gallery!;
  for (const id of ["scenes", "extras", "replay", "movies", "cg", "music"] as const) {
    gallery.send({ type: "category", id });
  }
  expect(events).toEqual(initial);
  const track = gallery.read().music.find((t) => t.url !== title)!;
  gallery.send({ type: "music", id: track.id });
  expect(current()).toBe(track.url);
  gallery.send({ type: "toggle" });
  app.onHost({ type: "unlock" });
  expect(current()).toBeUndefined();
  gallery.send({ type: "stop" });
  expect(current()).toBe(title);
  gallery.send({ type: "music", id: track.id });
  gallery.send({ type: "category", id: "cg" });
  expect(current()).toBe(title);
  gallery.send({ type: "category", id: "music" });
  gallery.send({ type: "music", id: track.id });
  gallery.send({ type: "chapter", id: "root" });
  expect(current()).toBe(title);
  // Track 31 already owns the same URL when the Music Room takes over.
  gallery.send({ type: "music", id: 31 });
  expect(gallery.read().track?.url).toBe(title);
  expect(current()).toBe(title);
  gallery.send({ type: "toggle" });
  expect(current()).toBeUndefined();
  gallery.send({ type: "category", id: "movies" });
  expect(current()).toBe(title);
  const src = gallery.read().movies[0].src;
  gallery.send({ type: "movie", src });
  expect(current()).toBeUndefined();
  app.onHost({ type: "unlock" });
  expect(current()).toBeUndefined();
  gallery.send({ type: "movie", src: null });
  expect(current()).toBe(title);
  gallery.send({ type: "movie", src });
  send({ type: "back" });
  expect(current()).toBe(title);
  const beforeClose = events.slice();
  send({ type: "close" });
  expect(events).toEqual(beforeClose);
  expect(gallery.send({ type: "movie", src })).toBe(false);
  app.dispose();
});

test("manual confirmations are scoped to the original row and profile", async () => {
  const { app, db, durable } = open();
  await app.boot();
  app.root.send({ type: "newGame" });
  await settle();
  const play = app.play!;
  app.finishVideo(play.read().movie!.key);
  play.send({ type: "openPanel", panel: "save" });
  const library = app.library("save");
  const { read, send } = library;
  send({ type: "page", page: 99 });
  expect(read().index.counts).toHaveLength(10);
  expect(read().rows.map((r) => r.slot)).toEqual([54, 55, 56, 57, 58, 59]);
  send({ type: "save", slot: 59 });
  send({ type: "save", slot: 59 });
  const edit = read().edit!;
  expect(edit.action).toBe("overwrite");
  app.root.send({ type: "back" });
  expect(read().edit).toBeNull();
  expect(play.read().panel).toBe("save");
  send({ type: "save", slot: 59 });
  const before = durable.writes;
  send({ type: "confirm", id: edit.id });
  expect(durable.writes).toBe(before);
  db.renameSave(59, db.readSave(59)!, "other writer");
  send({ type: "confirm", id: read().edit!.id });
  expect(read().error).toContain("变更");
  send({ type: "external" });
  send({ type: "edit", slot: 59, action: "remove" });
  send({ type: "confirm", id: read().edit!.id });
  expect(db.readSave(59)).toBeNull();
  send({ type: "undo", index: 0 });
  expect(db.readSave(59)?.note).toBe("other writer");
  send({ type: "save", slot: 59 });
  durable.set("wa2.profile-revision", "new");
  const writes = durable.writes;
  send({ type: "confirm", id: read().edit!.id });
  expect(durable.writes).toBe(writes);
  expect(read().edit).toBeNull();
  app.dispose();
});

test("external import closes the in-game save panel during an overwrite", async () => {
  const { app } = open();
  await app.boot();
  app.root.send({ type: "newGame" });
  await settle();
  const play = app.play!;
  app.finishVideo(play.read().movie!.key);
  play.send({ type: "openPanel", panel: "save" });
  const library = app.library("save");
  library.send({ type: "save", slot: 0 });
  library.send({ type: "save", slot: 0 });
  expect(library.read().edit?.action).toBe("overwrite");
  app.onHost({ type: "hidden", hidden: true });
  expect(play.read().panel).toBe("save");
  app.onHost({ type: "import" });
  expect(play.read().panel).toBeNull();
  app.onHost({ type: "hidden", hidden: false });
  expect(play.read().panel).toBeNull();
  app.input("Escape");
  expect(play.read().panel).toBe("menu");
  app.dispose();
});

test("external import during replay disposes the gallery and exits to title", async () => {
  const { app, durable } = open();
  durable.set("wa2.read.1001", "AQ==");
  await app.boot();
  const { send, read } = app.root;
  send({ type: "open", name: "gallery" });
  const gallery = app.gallery!;
  const dispose = vi.spyOn(gallery, "dispose");
  gallery.send({ type: "category", id: "replay" });
  send({ type: "replay", scene: "1001" });
  await settle();
  expect(read().screen).toBe("replay");
  expect(dispose).not.toHaveBeenCalled();
  app.onHost({ type: "import" });
  expect(dispose).toHaveBeenCalledOnce();
  send({ type: "exit" });
  expect(read()).toMatchObject({ screen: "title", overlay: null, returnScene: "" });
  app.dispose();
});

test("invalid #scene=1999 navigation cleans the URL and preserves the active scene", async () => {
  const { app, host } = open();
  await app.boot();
  const location = vi.fn();
  host.location = location;
  app.onHost({ type: "navigate", scene: "1999" });
  expect(location).toHaveBeenCalledWith(null);
  app.root.send({ type: "newGame" });
  await settle();
  const play = app.play!;
  location.mockClear();
  app.onHost({ type: "navigate", scene: "1999" });
  expect(location).toHaveBeenCalledWith("1001");
  expect(app.play).toBe(play);
  app.dispose();
});

test("the host has attached the controller when subscribers first see play start", async () => {
  const { app, host } = open();
  await app.boot();
  let attached: number | undefined;
  host.attach = (_, start) => {
    attached = start.playId;
  };
  const observed: (number | undefined)[] = [];
  const off = app.root.subscribe(() => {
    if (app.root.read().start) observed.push(attached);
  });
  app.root.send({ type: "newGame" });
  expect(observed).toEqual([app.root.read().start!.playId]);
  off();
  app.dispose();
});

test("an import reloads settings and rejects pending profile applications", async () => {
  const { app, db, durable } = open();
  await app.boot();
  const { send, read } = app.root;
  send({ type: "open", name: "settings" });
  for (const index of [1, 2, 3, 0]) {
    send({ type: "options", action: { type: "tab", index } });
    expect(read().tab).toBe(index);
  }
  send({ type: "close" });
  send({ type: "panel", panel: "load" });
  const profile = app.profile(),
    raw = await profile.backup();
  const preview = await profile.preview(raw);
  db.saveSettings({ ...db.loadSettings(), bgm: 0 });
  app.onHost({ type: "import" });
  expect(read().settings.bgm).toBe(0);
  expect(read().title?.panel).toBeNull();
  const writes = durable.writes;
  expect(() => profile.apply(preview.id)).toThrow();
  expect(durable.writes).toBe(writes);
  app.dispose();
});

test("history search keeps original rewind indices and invalidates late voice completions", async () => {
  let finish!: (result: ReplayResult) => void;
  const replayVoice = vi.fn(
    () =>
      new Promise<ReplayResult>((resolve) => {
        finish = resolve;
      }),
  );
  const history = historyModel(
    [
      { index: 42, speaker: "A", text: "Ｈｅｌｌｏ", voice: "second", rewind: "choice" },
      { index: 41, speaker: "B", text: "older", voice: "first" },
    ],
    { replayVoice, stopReplay: vi.fn() },
    true,
  );
  history.send({ type: "play" });
  expect(replayVoice).toHaveBeenCalledWith("first");
  history.send({ type: "search", filter: "choice", query: "hello" });
  finish("ended");
  await settle();
  expect(history.read().matches.map((r) => r.line.index)).toEqual([42]);
  expect(replayVoice).toHaveBeenCalledTimes(1);
  history.dispose();
});

test("title load library deletes auto and numbered backups independently of the manual page", async () => {
  const { app, db, durable } = open();
  db.writeSave(0, save);
  db.deleteSave(0, save);
  const bin = durable.get("wa2.deleted.v1");
  expect(bin).toBeTruthy();
  db.writeAuto(save);
  db.writeCheckpoint(save);
  const latest = { ...save, idx: 1 };
  db.writeCheckpoint(latest);
  await app.boot();
  expect(app.root.read().title?.auto?.scene).toBe(save.scene);
  app.root.send({ type: "panel", panel: "load" });
  const { read, send } = app.library("load");
  send({ type: "page", page: 1 });
  for (const tab of ["quick", "deleted", "auto"] as const) {
    send({ type: "tab", tab });
    expect(read().rows[0].slot).toBe(0);
  }
  function remove(slot: number) {
    send({ type: "edit", action: "remove", slot });
    expect(send({ type: "confirm", id: read().edit!.id })).toBe(true);
  }
  remove(2);
  expect(read().notice).toBe("已删除备份 2。");
  expect(db.checkpoints()).toEqual([latest]);
  expect(db.readAuto()).toEqual(save);
  remove(0);
  expect(read().notice).toBe("已删除自动档。");
  expect(app.root.read().title).toMatchObject({ panel: "load", auto: null });
  expect(db.checkpoints()).toEqual([latest]);
  expect(durable.get("wa2.deleted.v1")).toBe(bin);
  send({ type: "tab", tab: "manual" });
  expect(read().page).toBe(1);
  app.dispose();
});
