import type { CancelSource, HintSignal, PreloadPort } from "../ports/assets.ts";
import { calendarFiles } from "../core/calendar.ts";
import type { Runner } from "../core/runner.ts";
import type { GameSession, SceneWait } from "../core/session.ts";
import type { SceneLibrary } from "../data/sceneLibrary.ts";
import {
  cardFiles,
  sceneryPreview,
  assetScope,
  soundUrl,
  movieUrl,
  type Manifest,
} from "../data/manifest.ts";
import type { SaveBlob } from "../core/save.ts";
import { prepareRestore } from "./sound.ts";
import { interludePlan } from "../core/interludeScript.ts";
import { ChapterHandoff } from "./chapterHandoff.ts";
import { MovieHandoff } from "./movieHandoff.ts";
import {
  savedFrame,
  castAfterDialogue,
  frameAfterWait,
  nextCalendar,
  nextWipe,
  upcomingImage,
  upcomingScene,
  voicedChapterExit,
} from "./lookahead.ts";

/** Speculative transfers only. The session can run without these hints;
 * neither network readiness nor a cancelled hint can move its cursor. */
export function readerPreload<S extends HintSignal>(
  io: PreloadPort<S>,
  manifest: Manifest,
  library: SceneLibrary<S>,
  setBuffering: (url: string | null) => void,
  painted: () => boolean,
) {
  const { audio, preloadImage, permitsPreload, permitsConstrainedPreload, watchPreload } = io;
  const chapter = new ChapterHandoff(io, manifest, library);
  const movieHandoff = new MovieHandoff(io);
  let artworkHint: { controller: CancelSource<S>; url: string } | undefined;
  let logoHint: CancelSource<S> | undefined, timedSkyHint: CancelSource<S> | undefined;

  const warmArtwork = (url: string, priority: boolean) => {
    if (artworkHint?.url === url && !artworkHint.controller.signal.aborted) return;
    artworkHint?.controller.abort();
    const controller = io.controller();
    artworkHint = preloadImage(url, controller.signal, priority ? "chapter" : "speculative")
      ? { url, controller }
      : undefined;
  };

  function enter(id: string, restoring: boolean) {
    setBuffering(null);
    chapter.enter(id, restoring);
    movieHandoff.cancel();
    audio.cancelEffectPreloads();
    audio.cancelSongPreload();
    logoHint?.abort();
    artworkHint?.controller.abort();
  }

  // Restore art and compressed audio belong to the foreground ticket.
  // The session adopts them as soon as the script is usable.
  function restore(blob: SaveBlob, signal: S, retain: (frame: Set<string>) => void) {
    const fast = permitsPreload();
    const plan = fast ? prepareRestore(audio, blob.sound, signal) : undefined;
    const saved = savedFrame(manifest, blob);
    if (!saved.size) return plan;
    retain(saved);
    const compact = manifest.savePreviews && permitsConstrainedPreload();
    if (fast) io.prepareSavedFrame(saved, signal);
    if (compact) io.prepareSavedPreview(saved, signal);
    const preview = sceneryPreview(manifest, blob.scene, blob.bg ?? blob.bgStems?.[0] ?? "");
    if (
      preview &&
      saved.has(preview.original) &&
      preview.original !== preview.url &&
      !io.cachedImage(preview.original) &&
      !io.cachedImage(preview.url) &&
      (fast || (compact && !manifest.losslessPlates?.includes(preview.original)))
    )
      preloadImage(preview.url, signal, "chapter");
    return plan;
  }
  function cancel() {
    movieHandoff.cancel();
    chapter.cancel();
    artworkHint?.controller.abort();
    logoHint?.abort();
    library.cancelPending();
  }

  function watchNetwork(session: GameSession) {
    const onChange = () => {
      artworkHint?.controller.abort();
      // Chromium also signals minor changes to RTT on the same 3G link.
      // Keep the movie's transfer if it is still eligible.
      if (!session.movie || !permitsConstrainedPreload()) movieHandoff.cancel();
      if (!chapter.constrained) {
        // The timed sky starts before ChapterHandoff owns the next scene.
        if (logoHint !== timedSkyHint || !permitsConstrainedPreload()) logoHint?.abort();
        library.cancelPending();
        chapter.cancel();
      }
      setBuffering(null);
    };
    return watchPreload(onChange, () => setBuffering(null));
  }

  function buffered(session: GameSession, ready: boolean, remainingMs?: number) {
    const r = session.runner;
    if (!r || session.loading || !session.movie || session.movieIndex !== session.movie.length - 1) return;
    if (!ready || session.skip || session.reduced || session.panel) movieHandoff.cancel();
    else void movieHandoff.prepare(manifest, r, true, remainingMs);
  }

  function duringWait(game: GameSession, runner: Runner, { step, pause, chapterPause }: SceneWait) {
    const canWarm = () => !game.skip && !game.panel;
    const { ms, card } = step;
    const upcoming = runner.events[runner.idx];
    if (runner.scene === "1001" && upcoming?.t === "movie" && upcoming.id === 1 && !game.skip) {
      if (permitsPreload(true)) setBuffering(movieUrl(manifest, upcoming.id * 10)?.split("|")[0] ?? null);
      else if (!game.reduced && canWarm() && step.ms > 450) movieHandoff.prepareOpening(manifest, runner);
    }
    if (pause && !game.skip && !game.reduced && !game.panel)
      void movieHandoff.prepare(manifest, runner, false);
    let next = card !== undefined || pause ? upcomingScene(runner, true) : undefined;
    let shot =
      pause && !next && card === undefined && ms >= 3000 && !game.reduced
        ? frameAfterWait(manifest, runner)
        : undefined;
    let cardDestination = card !== undefined ? next?.scene : undefined;
    let cardLabel = next && pause && card === undefined ? runner.chapterCard : undefined;
    return (visibleMs: number) => {
      const limited = !game.reduced && permitsConstrainedPreload();
      // Let the current shot and its sound start first. Count visible
      // time only. A tap that skips this wait never starts a timer.
      if (
        shot &&
        visibleMs >= (limited ? 1800 : 450) &&
        ms - visibleMs > 600 &&
        canWarm() &&
        !game.reduced &&
        (limited || permitsPreload()) &&
        !audio.effectStarting
      ) {
        chapter.nextShot(shot);
        shot = undefined;
      }
      // A new plate can halve the bandwidth just as the first audio
      // blocks start. Yield to the current cue, bounded by half the
      // shortest card so a stalled request cannot block incoming art.
      const waitingForCue = limited && card !== undefined && visibleMs < 5000 && audio.effectLoading(3);
      if (
        next &&
        !waitingForCue &&
        visibleMs >= (limited && card === undefined ? 0 : 200) &&
        canWarm() &&
        (permitsPreload() || limited)
      ) {
        chapter.prepare(next, game.reduced, card !== undefined ? "card" : "pause");
        next = undefined;
      }
      // A second tap can skip the entire logo. On 3G leave the first
      // half second to the small files both paths actually need.
      if (
        cardLabel !== undefined &&
        !next &&
        canWarm() &&
        !game.reduced &&
        (permitsPreload() || (permitsConstrainedPreload() && (!chapterPause || visibleMs >= 500)))
      ) {
        if (!logoHint || logoHint.signal.aborted) {
          logoHint = io.controller();
          void prepareCard(io, cardLabel, manifest, assetScope(manifest, runner.scene), logoHint.signal);
        }
        cardLabel = undefined;
      }
      // Once the actual card is on screen, use the quiet part of its
      // animation. Don't compete with the logo, plate or opening sound.
      if (cardDestination && !waitingForCue && visibleMs >= 2500 && !game.skip && !game.reduced) {
        chapter.cast(cardDestination);
        cardDestination = undefined;
      }
    };
  }

  function calendar(session: GameSession, dateHint: ReturnType<typeof nextCalendar>) {
    if (
      !session.runner ||
      !session.wait ||
      session.skip ||
      session.reduced ||
      session.panel ||
      session.loading ||
      (!permitsPreload() && !permitsConstrainedPreload())
    )
      return;
    if (!dateHint) return;
    const controller = io.controller();
    const files = calendarFiles(session.runner.scene, dateHint === "weekday");
    // On 3G give the tiny type sheets first use of the connection. The
    // actual card claims the same transfers before this effect cleans up.
    if (!permitsPreload()) files.pop();
    for (const url of files) preloadImage(url, controller.signal, "chapter");
    return watchPreload(() => controller.abort());
  }

  function voiceHint(session: GameSession, r: Runner) {
    const {
      line: visibleLine,
      sound: { voice0: voice },
    } = session;
    if (!voice || voice.loop || session.reduced || (!permitsConstrainedPreload() && !permitsPreload()))
      return;
    const dest = permitsConstrainedPreload() ? voicedChapterExit(r) : undefined;
    const cast = dest ? undefined : castAfterDialogue(manifest, r);
    if (!dest && !cast) return;
    let frame: () => void;
    const listen = () => {
      if (
        session.runner !== r ||
        session.line !== visibleLine ||
        voice !== session.sound.voice0 ||
        session.loading ||
        session.skip ||
        session.panel ||
        session.reduced ||
        (!permitsConstrainedPreload() && !(cast && permitsPreload())) ||
        !audio.voiceBusy()
      )
        return;
      const timing = audio.voiceWindow(voice.url);
      if (dest && timing && timing.remaining < 7) return;
      if (
        !timing ||
        timing.elapsed < 0.3 ||
        (cast && !audio.voicesReady(cast.voices)) ||
        audio.effectStarting ||
        !painted()
      ) {
        frame = io.frame(listen);
        return;
      }
      if (dest) chapter.voicedExit(dest);
      else if (cast) chapter.nextShot(cast.urls);
    };
    frame = io.frame(listen);
    return () => frame();
  }

  function skyHint(session: GameSession, r: Runner) {
    // In 1003 the last six seconds of subtitles already count as the
    // script's WAIT. Prepare just the sky, never the next chapter here.
    const visibleLine = session.line;
    if (r.pacing !== "hold" || !session.settings.timedDialogue || session.reduced || !upcomingScene(r))
      return;
    const label = r.chapterCard;
    if (label === undefined || label < 100 || !permitsConstrainedPreload()) return;
    let frame: () => void;
    const settle = () => {
      if (
        session.line !== visibleLine ||
        session.runner !== r ||
        session.loading ||
        session.skip ||
        session.panel ||
        !permitsConstrainedPreload() ||
        session.timedPaused ||
        session.reduced
      )
        return;
      if (session.shownMs < 900 || !painted()) {
        frame = io.frame(settle);
        return;
      }
      if (logoHint && !logoHint.signal.aborted) return;
      const controller = io.controller();
      logoHint = timedSkyHint = controller;
      void prepareCard(io, label, manifest, assetScope(manifest, r.scene), controller.signal);
    };
    frame = io.frame(settle);
    return () => {
      frame();
      // The following wait adopts this same controller on normal advance.
      if (session.line === visibleLine) timedSkyHint?.abort();
    };
  }

  function artHint(session: GameSession, r: Runner) {
    const visibleLine = session.line;
    const wipe = !session.reduced && nextWipe(manifest, r);
    const eligible = () => permitsPreload() || (!!wipe && permitsConstrainedPreload());
    if (!eligible()) return;
    const current = () =>
      !session.loading &&
      !session.skip &&
      !session.panel &&
      session.line === visibleLine &&
      session.runner === r &&
      eligible();
    const url = wipe || upcomingImage(manifest, r);
    const scene = !wipe && upcomingScene(r);
    if (!url && !scene) return;
    let artTimer: (() => void) | undefined, sceneTimer: (() => void) | undefined;
    const hint = () => {
      if (!url || !current() || !painted()) return;
      if (wipe && audio.effectStarting) {
        artTimer = io.delay(300, hint);
        return;
      }
      warmArtwork(url, !!wipe);
    };
    // On a cold connection the current frame may take longer than the
    // entire delay. Start counting only after its textures are available.
    const settle = () => {
      if (!current()) return;
      if (!painted()) {
        frame = io.frame(settle);
        return;
      }
      if (url) artTimer = io.delay(600, hint);
      if (scene)
        sceneTimer = io.delay(500, () => {
          if (current() && painted()) chapter.prepare(scene, session.reduced, "reading");
        });
    };
    let frame = io.frame(settle);
    return () => {
      frame();
      artTimer?.();
      sceneTimer?.();
    };
  }

  function reading(session: GameSession) {
    if (session.skip || session.panel) return cancel();
    if (session.loading) {
      artworkHint?.controller.abort();
      library.cancelPending();
      return;
    }
    const r = session.runner;
    if (!session.line || !r || session.hidden) return;
    const voice = voiceHint(session, r),
      sky = skyHint(session, r),
      art = artHint(session, r);
    // The stage can adopt an already-started transfer on normal advance.
    return () => {
      voice?.();
      sky?.();
      art?.();
    };
  }

  return {
    chapter,
    restore,
    movieHandoff,
    enter,
    cancel,
    watchNetwork,
    buffered,
    duringWait,
    calendar,
    reading,
    releaseLogo: () => logoHint?.abort(),
  };
}

// The preceding Wait can be tapped away without ever entering CATCH.
// Register a cancellable hint, not an untracked reader. The constructor
// adopts these transfers before the caller releases the hint.
async function prepareCard<S extends HintSignal>(
  io: PreloadPort<S>,
  label: number,
  manifest: Manifest,
  scope: string,
  signal: S,
) {
  const { audio, preloadImage, preparedImages } = io;
  if (signal.aborted || ![0, 1, 100, 101, 102].includes(label)) return;
  const files: string[] = [];
  for (const url of cardFiles(label, manifest, scope)) {
    if (!url) return;
    files.push(url);
    preloadImage(url, signal, "chapter");
  }
  // The first visual is the blocking operation. Only after it is
  // available give spare time to the compressed, still silent cue.
  const sound = soundUrl(manifest, scope, interludePlan(label).sound);
  if (sound && (await preparedImages(files, signal)) && !signal.aborted)
    await audio.preloadEffect(sound, signal);
}
