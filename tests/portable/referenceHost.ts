import {
  createApp,
  createPersistence,
  SceneLibrary,
  type AudioPort,
  type HintSignal,
  type PreloadPort,
  type Manifest,
  type RenderFrame,
  type HostPorts,
  type HostEvent,
  type MusicRoom,
  type PlayVM,
  type ChannelFact,
  type MusicPosition,
} from "../../src/engine/index.ts";

export function memory() {
  const data = new Map<string, string>();
  let writes = 0;
  return {
    data,
    get writes() {
      return writes;
    },
    keys: () => [...data.keys()],
    get: (key: string) => data.get(key) ?? null,
    set(key: string, value: string) {
      writes++;
      data.set(key, value);
    },
    remove(key: string) {
      writes++;
      data.delete(key);
    },
  };
}
const noop = () => {};
function cancellation() {
  const listeners = new Set<() => void>();
  const signal: HintSignal = {
    aborted: false,
    throwIfAborted() {
      if (this.aborted) throw new Error("Cancelled");
    },
    addEventListener(_, fn) {
      listeners.add(fn);
    },
    removeEventListener(_, fn) {
      listeners.delete(fn);
    },
  };
  return {
    signal,
    abort() {
      Object.assign(signal, { aborted: true });
      listeners.forEach((fn) => fn());
    },
    finish: noop,
  };
}
export function referenceHost(read: (path: string) => string, durable = memory()) {
  const tab = memory(),
    events: string[] = [],
    frames: RenderFrame[] = [],
    models: PlayVM[] = [];
  const manifest: Manifest = JSON.parse(read("manifest.json"));
  let time = 0,
    seed = 0;
  const now = () => new Date(1700000000000 + time).toISOString();
  const asset = (path: string) => read(path.replace(/^data\//, ""));
  let notify: ((event: HostEvent) => void) | undefined;
  const db = createPersistence(
    {
      durable,
      tab,
      now,
      randomBytes: (n) => new Uint8Array(n).fill(++seed),
      changed(kind, key) {
        events.push(kind + " " + key);
        notify?.({ type: kind === "import" ? "import" : "refresh" });
      },
    },
    () => ({
      locales: manifest.locales,
      readProgram: async (path) => JSON.parse(asset(path)),
      readScript: async (path) => asset(path),
      cancel: noop,
    }),
  );
  let channel: ChannelFact | undefined,
    offset = 0;
  const audio: AudioPort<HintSignal> & MusicRoom = {
    facts: () => ({ running: true, supported: true, seEnabled: true, channels: channel ? [channel] : [] }),
    unlock: () => events.push("unlock"),
    resume: noop,
    suspend: noop,
    setBgmDuck: noop,
    mixVolumes: noop,
    replayVoice: async () => "ended",
    stopReplay: noop,
    leaveVoiceLine: noop,
    playTogether: noop,
    playBgm(url, ms, tail, loop, _, position) {
      offset = time - 1000 * ((position?.seconds ?? 0) + (position?.part ? 2 : 0));
      channel = {
        key: "bgm",
        url,
        tail,
        loop,
        scheduled: true,
        hasClock: true,
        synchronizing: false,
        concert: "none",
        audible: true,
        replay: false,
      };
      events.push("bgm " + url + " " + ms);
    },
    bgmClock() {
      if (!channel) return;
      const elapsed = (time - offset) / 1000;
      const position: MusicPosition =
        channel.tail && elapsed >= 2
          ? { part: 1, seconds: (elapsed - 2) % 10 }
          : { part: 0, seconds: elapsed };
      return { position, duration: position.part ? 10 : 2 };
    },
    stopBgmNow() {
      channel = undefined;
    },
    stop(key, ms) {
      events.push("stop " + key + " " + ms);
      if (key === "bgm") channel = undefined;
    },
    stopAll() {
      channel = undefined;
    },
    playVoice: noop,
    playSe: noop,
    prepareSe: noop,
    level: noop,
    position: () => undefined,
    volumes: { bgm: 1, voice: 1, se: 1 },
    prepareRestore: () => undefined,
    preloadSong: async () => false,
    preloadEffect: async () => {},
    cancelSongPreload: noop,
    cancelEffectPreloads: noop,
    voicesReady: () => true,
  };
  const preload: PreloadPort<HintSignal> = {
    audio: {
      ...audio,
      effectStarting: false,
      effectLoading: () => false,
      voiceBusy: () => false,
      voiceWindow: () => undefined,
    },
    now: () => time,
    controller: cancellation,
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
  const host: HostPorts<HintSignal> = {
    listen(send) {
      notify = send;
      return () => {
        notify = undefined;
      };
    },
    db,
    audio,
    loadManifest: async () => manifest,
    play(start, exit) {
      events.push("start " + start.playId + " " + start.startScene);
      return {
        db,
        audio,
        preload,
        now,
        exit,
        reduced: true,
        seeds: [7, 13],
        library: new SceneLibrary(manifest, {
          readText: async (_, key) => asset(key),
          prefetch: cancellation,
        }),
        text: {
          measure: (key) => ({
            key,
            width: 320,
            height: 90,
            panelHeight: 140,
            scrollHeight: 90,
            scrollTop: 0,
            lineHeight: 30,
            fragments: [],
          }),
          scroll: () => 0,
        },
        stage: {
          assets: { image: (id) => ({ id, generation: 1, width: 1280, height: 720 }) },
          present(frame) {
            frames.push(frame);
            return { frameId: frame.frameId, accepted: true };
          },
          capture: async () => undefined,
          dispose: noop,
        },
        failed(id, error) {
          events.push(id + " " + String(error));
        },
      };
    },
  };
  const app = createApp(host);
  function frame(ms = 100) {
    time += ms;
    app.frame(time);
    if (app.play) models.push(app.play.read());
  }
  return { host, app, db, durable, tab, events, frames, models, frame, manifest };
}
export async function settle() {
  for (let n = 0; n < 32; n++) await Promise.resolve();
}

export async function journey(read: (path: string) => string) {
  const first = referenceHost(read);
  await first.app.boot();
  first.app.root.send({ type: "newGame" });
  await settle();
  const game = first.app.play!;
  first.app.finishVideo(game.read().movie!.key);
  first.frame();
  const opening = game.read().line!.text;
  game.send({ type: "advance" });
  first.frame();
  const line = game.read().line!.text;
  game.send({ type: "openPanel", panel: "save" });
  const saves = first.app.library("save");
  saves.send({ type: "save", slot: 0 });
  const save = first.db.readSave(0)!;
  if (!save || save.idx !== 15) throw new Error("Manual save failed");
  first.app.dispose();
  const next = referenceHost(read, first.durable);
  const { app, frame, db, tab, durable } = next;
  await app.boot();
  const send = app.root.send;
  send({ type: "panel", panel: "load" });
  const library = app.library("load");
  library.send({ type: "load", slot: 0 });
  await settle();
  frame();
  if (app.play?.read().line?.text !== line) throw new Error("Cold restore mismatch");
  send({ type: "exit" });
  app.onHost({ type: "navigate", scene: "2004" });
  await settle();
  const play = app.play!;
  for (let i = 0; i < 300 && !play.read().choices.length; i++) {
    const movie = play.read().movie;
    if (movie) app.finishVideo(movie.key);
    else play.send({ type: "advance" });
    frame(500);
  }
  const choice = play.read().choices[0];
  if (!choice) throw new Error("Choice missing");
  play.send({ type: "choose", value: choice.value });
  frame();
  if (play.read().choices.length || !db.journey().nodes.length) throw new Error("Choice not recorded");
  send({ type: "exit" });
  send({ type: "open", name: "gallery" });
  app.gallery!.send({ type: "chapter", id: "root" });
  app.gallery!.send({ type: "category", id: "replay" });
  const writes = durable.writes + tab.writes;
  send({ type: "replay", scene: "1001" });
  await settle();
  const replay = app.play!;
  if (!replay?.read().replay) throw new Error("Replay missing");
  app.finishVideo(replay.read().movie!.key);
  replay.send({ type: "advance" });
  frame();
  replay.send({ type: "quickSave" });
  app.library("save").send({ type: "save", slot: 1 });
  app.onHost({ type: "hidden", hidden: true });
  app.onHost({ type: "hidden", hidden: false });
  replay.send({ type: "exit" });
  if (durable.writes + tab.writes !== writes) throw new Error("Replay wrote progress");
  const gallery = app.gallery!.read();
  if (gallery.category !== "replay" || gallery.chapter !== "root" || app.root.read().returnScene !== "1001")
    throw new Error("Gallery lost");
  send({ type: "back" });
  send({ type: "panel", panel: "load" });
  const profile = app.profile();
  const raw = await profile.backup();
  const preview = await profile.preview(raw);
  profile.apply(preview.id);
  if (app.root.read().title?.panel !== "load")
    throw new Error("Local import closed the dialog before reload");
  if (db.readSave(0)?.idx !== 15) throw new Error("Profile restore failed");
  app.dispose();
  return {
    opening,
    line,
    choice,
    save,
    raw,
    preview,
    events: [...first.events, ...next.events],
    frames: [...first.frames, ...next.frames],
    models: [...first.models, ...next.models],
  };
}
