import { GameSession } from "../core/session.ts";
import type { GameAction } from "../core/actions.ts";
import type { SaveBlob } from "../core/save.ts";
import type { Manifest } from "../data/manifest.ts";
import type { SceneLibrary } from "../data/sceneLibrary.ts";
import type { HintSignal, PreloadPort } from "../ports/assets.ts";
import type { TextMetricsPort } from "../ports/text.ts";
import type { SessionPorts } from "../ports/runtime.ts";
import type { AudioPort } from "../ports/audio.ts";
import type { VideoPort, VideoEvent } from "../ports/video.ts";
import type { Persistence } from "../persistence/index.ts";
import type { Settings } from "../persistence/settings.ts";
import type { PendingChoice } from "../persistence/pendingChoice.ts";
import { storyFilms, videoPolicy } from "../media/videoPolicy.ts";
import { AudioPolicy } from "../media/audioPolicy.ts";
import { captureSound, restoreSound } from "../media/sound.ts";
import { readerPreload } from "../media/readerPreload.ts";
import { entryPlate, indexedPlate, nextCalendar } from "../media/lookahead.ts";
import { ReadingState } from "../reading/readingState.ts";
import type { Binding } from "../vm/common.ts";
import type { PlayVM, PlayAction, PlayStatus } from "../vm/play.ts";
import { frameLoop, type PlayStage } from "./frameLoop.ts";
import { playPresenter } from "./playPresenter.ts";
import { permitsAction } from "./routing.ts";
import { sceneLoader, SceneTimeout } from "./sceneLoader.ts";
import { sessionProgress } from "./sessionProgress.ts";

export interface PlayStart {
  playId: number;
  manifest: Manifest;
  settings: Settings;
  replay?: boolean;
  startScene: string;
  startBlob?: SaveBlob | null;
  startSelection?: PendingChoice;
}
export interface PlayHost<S extends HintSignal> {
  library: SceneLibrary<S>;
  preload: PreloadPort<S>;
  audio: AudioPort<S>;
  stage: PlayStage;
  db: Persistence;
  text?: TextMetricsPort;
  returnSites?: SessionPorts["returnSites"];
  reduced?: boolean;
  seeds?: [number, number];
  now(): string;
  exit(): void;
  closeMenu?(): void;
  focusChoice?(index: number): void;
  scene?(id: string): void;
  location?(id: string): void;
  scenery?(blob: SaveBlob): void;
  failed?(id: string, error: unknown): void;
  offline?(): boolean;
  modal?(): boolean;
  loading?(id: string): { finish(): void };
}
export function createPlayController<S extends HintSignal>(props: PlayStart, host: PlayHost<S>) {
  const { playId, manifest, replay, startScene } = props;
  const { audio, library, preload: io } = host;
  const policy = new AudioPolicy(() => audio.facts());
  const reading = new ReadingState(playId, host.focusChoice);
  const status: PlayStatus = { request: null, errors: [], toast: null, stale: false };
  const listeners = new Set<() => void>();
  const present = playPresenter(playId, startScene, !!replay);
  let settings = props.settings,
    disposed = false,
    hidden = false,
    buffering: string | null = null;
  let cancelToast: (() => void) | undefined, retryScene: (() => void) | undefined;
  function toast(message: string, error = false) {
    if (error) {
      if (!status.stale && !status.errors.includes(message)) status.errors = [...status.errors, message];
    } else {
      status.toast = message;
      cancelToast?.();
      cancelToast = io.delay(3000, () => {
        status.toast = null;
        publish();
      });
    }
    publish();
  }
  const progress = sessionProgress(host.db, manifest, {
    replay,
    scene: host.location,
    scenery: host.scenery,
    capture: () => loop.capture(),
    stale(value) {
      if (status.stale !== value) {
        status.stale = value;
        publish();
      }
    },
  });
  const loop = frameLoop(host.stage, manifest, policy, progress.artwork, host.seeds);
  const preload = readerPreload(
    io,
    manifest,
    library,
    (url) => {
      if (buffering !== url) {
        buffering = url;
        publish();
      }
    },
    () => loop.painted,
  );
  const { chapter, movieHandoff } = preload;
  const loader = sceneLoader(
    io,
    (id, signal) => library.load(id, signal),
    (id) => {
      status.request = null;
      retryScene = undefined;
      const task = host.loading?.(id);
      publish();
      return {
        slow() {
          status.request = { id };
          publish();
        },
        finish() {
          task?.finish();
        },
      };
    },
  );
  function createSession(): GameSession {
    let prepared: ReturnType<typeof preload.restore>;
    let first: string | undefined;
    let warmWait: ((elapsed: number) => void) | undefined;
    const canWarm = (): boolean => !game.skip && !game.panel;
    const game: GameSession = new GameSession(
      {
        manifest,
        returnSites: host.returnSites,
        now: host.now,
        changed: () => {
          loop.invalidate();
          publish();
        },
        toast,
        exit: host.exit,
        closeMenu: host.closeMenu,
        reading: () => reading,
        weather: (r) => loop.state.weatherSnapshot(r),
        playback: audio,
        captureSound: (state) => captureSound(audio, state),
        restoreSound: (state) => {
          restoreSound(audio, state, prepared);
          prepared = undefined;
        },
        leaveVoice: () => audio.leaveVoiceLine(),
        voicePlaying: (url) => policy.voicePlaying(url),
        voiceBusy: (channel) => policy.voiceBusy(channel),
        effectBusy: (channel) => policy.effectBusy(channel),
        voiceStarted: (channel) => policy.voiceStarted(channel),
        voicePending: (channel) => policy.voicePending(channel),
        effectPending: (channel) => policy.effectPending(channel),
        channelActive: (key) => policy.channelActive(key),
        ...progress.ports,
        cancelMovieHandoff: () => {
          movieHandoff.cancel();
          buffering = null;
        },
        loadScene(id, blob, transition) {
          preload.enter(id, !!blob);
          return loader.load(id, (signal) => {
            first = !blob
              ? indexedPlate(
                  manifest,
                  { scene: id, label: transition?.label, idx: transition?.idx },
                  game.reduced,
                )
              : undefined;
            if (first && canWarm()) chapter.entry(id, first);
            prepared =
              blob?.route && !transition
                ? preload.restore(blob, signal, (frame) => host.stage.retain?.(frame))
                : undefined;
          });
        },
        sceneReady(data, runner, blob) {
          const { id, program } = data;

          loop.enter(runner, !!blob?.route);
          library.commit(data);
          if (!blob && !first && canWarm())
            chapter.entry(id, entryPlate(manifest, { scene: id, idx: runner.idx }, program, game.reduced));
          host.scene?.(id);
          status.request = null;
        },
        sceneFailed(id, error, invalidSave, retry) {
          const timedOut = error instanceof SceneTimeout;
          loader.cancel();
          prepared = undefined;
          chapter.cancel();
          host.failed?.(id, error);
          retryScene = retry;
          status.request =
            invalidSave && !timedOut
              ? { id, invalidSave }
              : { id, offline: host.offline?.(), timedOut, retry: true };
          publish();
        },

        waitStarted(runner, wait) {
          warmWait = preload.duringWait(game, runner, wait);
          loop.wait(runner, wait.step);
        },
        waitFrame(wait, ms) {
          warmWait?.(wait.elapsed);
          if (loop.card?.advance(ms, wait.cardTick) !== undefined) preload.releaseLogo();
        },
        waitEnded(runner, { step, chapterPause }, tapped) {
          warmWait = undefined;
          if (tapped && (loop.card || chapterPause)) preload.releaseLogo();
          loop.clearCard();
          if (tapped && (step.actor || step.plate || loop.state.loadingPlate)) loop.finish(runner);
        },
      },
      props.settings,
    );
    game.reduced = !!host.reduced;
    return game;
  }

  const session = createSession();
  const filmFor = storyFilms();
  const video = videoPolicy(
    () => session.dispatch({ type: "movieEnded" }),
    (ready, remaining) => preload.buffered(session, ready, remaining),
  );
  let line = session.line;
  let vm = present(session, status, settings, 0, null);
  const unwatch = preload.watchNetwork(session);
  // Coalesce synchronous session changes before replacing speculative work.
  function watchHints() {
    let previous: unknown[] = [];
    let cancel: (() => void) | undefined;
    return (deps: unknown[], start?: () => void | (() => void)) => {
      if (start && previous.length === deps.length && deps.every((d, i) => previous[i] === d)) return;
      previous = deps;
      cancel?.();
      cancel = start?.() || undefined;
    };
  }
  const calendar = watchHints(),
    passage = watchHints();
  let queued = false;
  function refresh() {
    queued = false;
    if (disposed) return;
    const { runner, skip, panel, reduced, wait, hidden, line } = session;
    const hint = wait && runner ? nextCalendar(runner) : undefined;
    calendar([runner?.scene, hint, skip, panel, reduced], () => preload.calendar(session, hint));
    passage([line, skip, panel, hidden, reduced, settings.timedDialogue], () => preload.reading(session));
  }
  function publish() {
    if (disposed) return;
    if (line !== session.line) {
      line = session.line;
      reading.begin(line);
      if (line && host.text) {
        reading.reveal(session.reveal);
        reading.onOffset = (offset) => dispatch({ type: "readOffset", offset });
        reading.attach(host.text);
      }
    }
    const film = filmFor(session.movie, session.movieIndex, buffering);
    if (!!vm.movie?.active !== !!film?.active) audio.setBgmDuck(!!film?.active);
    video.set(film);
    vm = present(session, status, settings, reading.key.lineId, film, loop.card);
    listeners.forEach((fn) => fn());
    if (!queued) {
      queued = true;
      void Promise.resolve().then(refresh);
    }
  }
  function dispatch(action: GameAction, modal = false) {
    if (disposed || !permitsAction(session, action, modal || hidden || !!host.modal?.())) return;
    if (replay && action.type === "openPanel" && action.panel !== "history") return host.exit();
    if (!progress.allows(action) || (replay && (action.type === "save" || action.type === "restoreSave")))
      return;
    return session.dispatch(action);
  }
  const binding: Binding<PlayVM, PlayAction> = {
    read: () => vm,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    send(action) {
      if (disposed) return;
      switch (action.type) {
        case "exit":
          return host.exit();
        case "retry":
          if (status.request?.id === action.id) retryScene?.();
          return;
        case "dismiss":
          status.errors = status.errors.filter((e) => e !== action.message);
          publish();
          return;
        case "readOffset":
          if (action.lineId !== reading.key.lineId) return;
      }
      return dispatch(action);
    },
  };
  function suspend() {
    if (disposed) return;
    dispatch({ type: "stopHeldSkip" });
    if (replay) session.suspend();
    else progress.suspend(() => session.suspend());
  }
  function visibility(value: boolean) {
    if (disposed || hidden === value) return;
    hidden = value;
    loop.reset(io.now());
    if (hidden) {
      suspend();
      audio.suspend();
    } else audio.resume();
  }
  let detachVideo: (() => void) | undefined;
  return {
    binding,
    reading,
    dispatch,
    session,
    toast,
    closePanel() {
      if (!disposed && session.panel) session.dispatch({ type: "closePanel" });
    },
    start() {
      if (!disposed) {
        loop.reset(io.now());
        return session.start(startScene, props.startBlob, props.startSelection);
      }
    },
    attachVideo(port: VideoPort, key: number, status: (e: VideoEvent) => void) {
      if (disposed || key !== vm.movie?.key) return () => {};
      detachVideo?.();
      const off = port.listen((event) => {
        if (!disposed && event.key === key && video.receive(event)) status(event);
      });
      const update = () => {
        if (vm.movie?.key === key) port.set(vm.movie);
      };
      const stop = binding.subscribe(update);
      const detach = () => {
        if (detachVideo !== detach) return;
        detachVideo = undefined;
        stop();
        off();
        port.set(null);
      };
      detachVideo = detach;
      update();
      return detach;
    },
    finishVideo(key: number) {
      if (!disposed && vm.movie?.key === key) video.finish();
    },
    settings(next: Settings) {
      if (!disposed) {
        settings = next;
        session.settings = next;
        if (next.locale) session.setLocale(next.locale);
        publish();
      }
    },
    tick(ms: number) {
      if (!disposed && !hidden) {
        session.tick(ms);
        if (host.text) reading.reveal(session.reveal);
      }
    },
    resumeClock() {
      loop.rebase(io.now());
    },
    get nextFrameMs() {
      if (disposed || hidden || loader.pending || session.panel || !session.runner) return Infinity;
      if (session.loading) return session.endCard ? session.nextTickMs : Infinity;
      return loop.active ? 0 : session.nextTickMs;
    },
    frame(now: number, obscured = false) {
      if (!disposed) {
        loop.tick(session, now, hidden, obscured, loader.pending);
        if (host.text) reading.reveal(session.reveal);
      }
    },
    restored() {
      loop.restore(io.now());
    },
    suspend,
    visibility,
    pageHide() {
      // Another tab may have replaced the profile since visibilitychange.
      if (hidden) suspend();
      else visibility(true);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      detachVideo?.();
      cancelToast?.();
      unwatch();
      calendar([]);
      passage([]);
      session.cancel();
      preload.cancel();
      loader.cancel();
      loop.dispose();
      progress.dispose();
      reading.begin(null);
      audio.stopAll();
      audio.setBgmDuck(false);
    },
  };
}
export type PlayController = ReturnType<typeof createPlayController>;
