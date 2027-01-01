import type { Manifest } from "../core/media.ts";
import type { SaveBlob } from "../core/save.ts";
import { MissingManifest, type HintSignal, type ManifestPort } from "../ports/assets.ts";
import type { AudioPort } from "../ports/audio.ts";
import type { Persistence } from "../persistence/index.ts";
import { TitleBgmController } from "../media/titleBgm.ts";
import {
  createPlayController,
  type PlayHost,
  type PlayController,
  type PlayStart,
} from "./playController.ts";
import { backTarget } from "./routing.ts";
import type { ControlsAction, ControlsVM } from "../vm/controls.ts";
import type { InputPrefs } from "../core/inputPrefs.ts";
import { snapshot, type Binding } from "../vm/common.ts";
import { titleModel, type TitleVM, type TitleAction } from "../vm/title.ts";
import { optionsModel, updateOptions, type OptionsVM, type OptionsAction } from "../vm/options.ts";
import { galleryModel, type MusicRoom } from "../vm/gallery.ts";
import { historyModel } from "../vm/history.ts";
import { profileTransfer, saveLibrary, journeyModel, type LibraryMode } from "../vm/saveLibrary.ts";
import type { HistoryItem } from "../vm/play.ts";
import { routeInput } from "../input/routeInput.ts";

export type HostEvent =
  | { type: "navigate"; scene: string | null }
  | { type: "import" | "refresh" | "unlock" | "online" }
  | { type: "hidden"; hidden: boolean };
export interface HostPorts<S extends HintSignal> extends ManifestPort {
  db: Persistence;
  audio: AudioPort<S> & MusicRoom;
  navigation?(): string | null;
  location?(scene: string | null): void;
  prepare?(manifest: Manifest, scene: string): void;
  ready?(manifest: Manifest): void;
  listen?(send: (event: HostEvent) => void): () => void;
  play(start: PlayStart, exit: () => void): PlayHost<S>;
  attach?(play: PlayController, start: PlayStart): void;
  coarse?: boolean;
}
type Overlay = "settings" | "manual" | "gallery";
export interface AppVM extends OptionsVM {
  screen: "boot" | "title" | "startup" | "play" | "replay";
  manifest: Manifest | null;
  title: TitleVM | null;
  overlay: Overlay | null;
  start: PlayStart | null;
  returnScene: string;
  failed: boolean;
  bootError: string | null;
  missingManifest?: boolean;
}
export type AppAction =
  | TitleAction
  | { type: "open"; name: Overlay }
  | { type: "back" | "close" | "retryBoot" | "exit" | "failed" }
  | { type: "replay"; scene: string }
  | { type: "options"; action: OptionsAction };
export function appShell<S extends HintSignal>(
  host: HostPorts<S>,
  input: {
    controls: Binding<ControlsVM, ControlsAction>;
    preferences: Pick<Binding<{ input: InputPrefs }, never>, "read" | "subscribe">;
    dispose(): void;
  },
) {
  const { db, audio } = host;
  const guide = () => input.controls.read().guide;
  const state = snapshot<AppVM>({
    ...optionsModel(db, audio),
    screen: "boot",
    manifest: null,
    title: null,
    overlay: null,
    start: null,
    returnScene: "",
    failed: false,
    bootError: null,
  });

  const bgm = new TitleBgmController({
    state: () => ({ bgm: audio.facts().channels.find((c) => c.key === "bgm")?.url ?? null }),
    playBgm: (url, ms, tail) => audio.playBgm(url, ms ?? 0, tail, true, 1),
    stop: (key, ms) => audio.stop(key, ms),
    resume: () => audio.unlock(),
  });
  let applyingProfile = false;
  let disposed = false,
    attempt = 0,
    serial = 0,
    scope = 0;
  let history: ReturnType<typeof historyModel> | undefined;
  let play: PlayController | undefined, gallery: ReturnType<typeof galleryModel> | undefined;
  let offGallery: (() => void) | undefined;
  function disposeGallery() {
    offGallery?.();
    offGallery = undefined;
    gallery?.dispose();
    gallery = undefined;
  }
  function syncTitle(s: AppVM) {
    const media = s.overlay === "gallery" ? gallery?.read() : undefined;
    bgm.sync({
      manifest: s.manifest,
      overlay: s.overlay,
      galleryTrack: media?.track?.url,
      galleryMovie: media != null && media.film !== null,
      screen:
        s.screen === "startup" ? "title" : s.screen === "play" || s.screen === "replay" ? "game" : s.screen,
      startupMovie: s.screen === "startup",
      bgmVolume: s.settings.bgm,
    });
  }
  function update(patch: Partial<AppVM>) {
    const s = { ...state.read(), ...patch };
    const { settings, manifest } = s;
    if (settings !== state.read().settings || manifest !== state.read().manifest) {
      const { bgm, se, voice, voiceMix } = settings;
      audio.mixVolumes({ bgm, se, voice }, manifest?.sound.voiceRoles, voiceMix);
      if (patch.settings) play?.settings(settings);
    }
    if (s.overlay !== state.read().overlay) {
      offGallery?.();
      offGallery = s.overlay === "gallery" ? gallery?.subscribe(() => syncTitle(state.read())) : undefined;
    }
    syncTitle(s);
    state.update(patch);
  }
  function begin(scene: string, blob?: SaveBlob | null, replay = false, restore = false) {
    const { manifest, settings } = state.read();
    if (disposed || !manifest || !manifest.scripts.root.includes(scene)) return;
    scope++;
    opened = undefined;
    bgm.stop();
    audio.unlock();
    history?.dispose();
    play?.dispose();
    play = undefined;
    if (!replay) disposeGallery();
    const startSelection = restore ? db.pendingChoice(manifest, blob ?? null) : undefined;
    if (!replay) {
      if (!startSelection) db.clearPendingChoice();
      host.location?.(scene);
    }
    const playId = ++serial;
    const start = { playId, manifest, settings, startScene: scene, startBlob: blob, startSelection, replay };
    const ports = host.play(start, () => {
      if (!disposed && playId === state.read().start?.playId) exit();
    });
    const controller = createPlayController(start, {
      ...ports,
      modal: () => guide() || !!state.read().overlay || !!ports.modal?.(),
    });
    play = controller;
    host.attach?.(controller, start);
    update({ start, screen: replay ? "replay" : "play", title: null, overlay: null, failed: false });
    if (!host.attach) return controller.start();
  }
  function exit() {
    const { manifest, start } = state.read();
    if (!manifest || !start) return;
    scope++;
    opened = undefined;
    history?.dispose();
    play?.dispose();
    play = undefined;
    if (!start.replay) {
      db.clearPendingChoice();
      db.rememberTab(null);
      host.location?.(null);
    }
    update({
      screen: "title",
      title: titleModel(db, manifest),
      start: null,
      failed: false,
      overlay: start.replay && gallery ? "gallery" : null,
      returnScene: start.replay && gallery ? start.startScene : "",
    });
  }
  async function boot() {
    if (disposed || state.read().manifest) return;
    const id = ++attempt;
    update({ bootError: null, missingManifest: false });
    try {
      const manifest = await host.loadManifest();
      if (disposed || attempt !== id) return;
      host.ready?.(manifest);
      const scene = host.navigation?.();
      if (scene && /^[1235]\d{3}(?:_\d+)*$/.test(scene) && manifest.scripts.root.includes(scene)) {
        update({ manifest });
        await begin(scene, db.resumeTab(scene), false, true);
        return;
      }
      db.clearPendingChoice();
      host.location?.(null);
      const title = titleModel(db, manifest);
      update({ manifest, title, screen: title.automatic && title.startup ? "startup" : "title" });
    } catch (e) {
      if (!disposed && attempt === id)
        update({
          bootError: e instanceof Error ? e.message : String(e),
          missingManifest: e instanceof MissingManifest,
        });
    }
  }
  function send(a: AppAction): void | boolean {
    if (disposed) return;
    const s = state.read(),
      { manifest, title, overlay, screen } = s;
    if (a.type === "retryBoot") {
      void boot();
      return;
    }
    if (!manifest) return;
    switch (a.type) {
      case "back": {
        if (!overlay && opened?.read().edit && opened.send({ type: "cancel" }) !== false) return;
        switch (backTarget(s, play?.binding.read().panel ?? null)) {
          case "gallery":
            if (gallery?.send({ type: "back" })) return;
            return send({ type: "close" });
          case "manual":
          case "settings":
            return send({ type: "close" });
          case "startup":
            return send({ type: "startup", open: false });
          case "titlePanel":
            return send({ type: "panel", panel: null });
          case "playPanel":
            play?.binding.send({ type: "closePanel" });
            return;
          case "exit":
            return exit();
          case "menu":
            play?.binding.send({ type: "openPanel", panel: "menu" });
            return;
        }
        return;
      }
      case "failed":
        if (play) {
          play.dispose();
          update({ failed: true });
        }
        return;
      case "exit":
        return exit();
      case "options":
        if (screen !== "replay" && (overlay === "settings" || a.action.type === "retry"))
          update(updateOptions(db, audio, manifest, s, a.action));
        return;
      case "close":
        if (!overlay) return;
        scope++;
        disposeGallery();
        update({ overlay: null });
        return;
      case "open":
        if (overlay || screen === "startup" || screen === "replay" || (!title && a.name !== "settings"))
          return;
        scope++;
        if (a.name === "gallery")
          gallery = galleryModel(db, manifest, audio, () => state.read().overlay === "gallery");
        update({ overlay: a.name, returnScene: "", tab: 0 });
        return;
      case "replay":
        if (
          overlay === "gallery" &&
          gallery?.read().category === "replay" &&
          db.replayGroups(manifest).some((g) => g.scenes.some((x) => x.id === a.scene))
        )
          void begin(a.scene, null, true);
        return;
    }
    if (!title) return;
    switch (a.type) {
      case "startup":
        if (title.startup && !overlay) update({ screen: a.open ? "startup" : "title" });
        return;
      case "automatic":
        try {
          db.saveStartup(!title.automatic);
          update({ title: { ...title, automatic: !title.automatic } });
          return true;
        } catch {
          return false;
        }
      case "panel":
        if (overlay || screen !== "title") return;
        scope++;
        update({ title: { ...title, panel: a.panel } });
        return;
      case "prepare":
        if (screen === "title" && !overlay) host.prepare?.(manifest, a.scene);
        return;
    }
    if (screen !== "title" || (overlay && !(overlay === "gallery" && a.type === "begin"))) return;
    if (a.type === "resumeAuto") {
      const save = db.readAuto();
      if (save) void begin(save.scene, save);
    } else if (a.type === "newGame") void begin("1001");
    else if (a.type === "begin") void begin(a.scene);
  }
  function onHost(e: HostEvent) {
    if (disposed) return;
    const s = state.read();
    switch (e.type) {
      case "navigate":
        if (!s.manifest) return;
        if (!e.scene) exit();
        else if (!s.manifest.scripts.root.includes(e.scene))
          host.location?.(play && !s.start?.replay ? play.binding.read().scene : null);
        else void begin(e.scene);
        return;
      case "unlock":
        return bgm.unlock();
      case "online":
        if (s.bootError && attempt === 1) void boot();
        return;
      case "hidden":
        if (play) play.visibility(e.hidden);
        else if (e.hidden) audio.suspend();
        else audio.resume();
        return;
      case "import":
        scope++;
        opened = undefined;
        // Keep the confirmation mounted during a local restore. Dismissing it
        // can trigger a history traversal before the host reloads the profile.
        if (!applyingProfile) {
          if (s.title?.panel) update({ title: { ...s.title, panel: null } });
          play?.closePanel();
        }
        disposeGallery();
        if (s.overlay === "gallery") update({ overlay: null });
        update(updateOptions(db, audio, s.manifest, s, { type: "import" }));
        break;
    }
    if (s.title && s.manifest) update({ title: titleModel(db, s.manifest, state.read().title?.panel) });
  }
  let opened: ReturnType<typeof saveLibrary> | undefined;
  function library(mode: LibraryMode) {
    const owner = scope,
      reader = play;
    const revision = db.progressSession();
    const current = reader?.binding.read().currentStop;
    function active() {
      if (disposed || owner !== scope || reader !== play || state.read().overlay) return false;
      if (!reader) return state.read().title?.panel === "load" && mode === "load";
      const { panel, replay } = reader.binding.read();
      return !replay && (panel === "menu" || panel === mode);
    }
    function load(blob: SaveBlob) {
      if (!active() || revision < 0 || db.progressSession() !== revision) return;
      if (reader) reader.dispatch({ type: "restoreSave", blob });
      else void begin(blob.scene, blob);
    }
    const model: ReturnType<typeof saveLibrary> = saveLibrary(
      db,
      {
        mode,
        load,
        onAutoDeleted: () => {
          if (state.read().title?.auto) onHost({ type: "refresh" });
        },
        save: reader ? (slot) => reader.dispatch({ type: "save", slot }) === true : undefined,
      },
      () => active() && opened === model,
    );
    opened = model;
    let preview: SaveBlob | undefined,
      ticket = 0;
    return {
      ...model,
      current,
      atTitle: !reader,
      async preview(raw: string) {
        const id = ++ticket;
        preview = undefined;
        const blob = await db.importSave(raw, state.read().manifest!.scripts.root);
        if (id !== ticket || !active() || opened !== model || db.progressSession() !== revision)
          throw new Error("Expired save preview");
        preview = blob;
        return blob;
      },
      accept(blob: SaveBlob) {
        if (opened === model && preview === blob) load(blob);
      },
      decision(id: string) {
        if (opened !== model || model.read().tab !== "journey") return;
        const node = db.journey().nodes.find((n) => n.id === id);
        if (node) load(node.save);
      },
      dispose() {
        if (opened === model) opened = undefined;
      },
    };
  }
  const off = host.listen?.(onHost);
  return {
    controls: input.controls,
    preferences: input.preferences,
    root: { read: state.read, subscribe: state.subscribe, send },
    boot,
    onHost,
    input(key: string, button = false) {
      if (disposed || guide()) return;
      const { overlay, screen, title } = state.read();
      if (key === "Escape" && (overlay || screen === "startup" || title?.panel || opened?.read().edit)) {
        send({ type: "back" });
        return "consume";
      }
      if (!play || overlay) return;
      const action = routeInput(play.session, db.getInputPrefs().keys, {
        key,
        button,
        overlay: false,
        blockEscape: false,
      });
      if (!action || typeof action === "string") return action;
      play.dispatch(action);
      return "consume";
    },
    get play() {
      return play?.binding;
    },
    get gallery() {
      return state.read().overlay === "gallery" ? gallery : undefined;
    },
    frame(now: number) {
      play?.frame(now, guide() || !!state.read().overlay);
    },
    finishVideo(key: number) {
      play?.finishVideo(key);
    },
    library,
    history(lines: readonly HistoryItem[]) {
      history?.dispose();
      history = historyModel(lines, audio, audio.facts().supported);
      return history;
    },
    journey: () => journeyModel(db),
    profile() {
      const owner = scope;
      const transfer = profileTransfer(
        db,
        state.read().manifest!.scripts.root,
        () => !disposed && owner === scope && !play && state.read().title?.panel === "load",
      );
      return {
        ...transfer,
        apply(id: number) {
          applyingProfile = true;
          try {
            transfer.apply(id);
          } finally {
            applyingProfile = false;
          }
        },
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      off?.();
      input.dispose();
      disposeGallery();
      history?.dispose();
      play?.dispose();
      bgm.stop(0);
    },
  };
}
