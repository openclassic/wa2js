import type { Film, VideoEvent, VideoPort } from "../../../engine/ports/video.ts";
import { attachVideoSource, type AttachedVideo } from "./hls.ts";

// One surface per mounted element. Only activation can retain an attachment.
export function videoSurface(v: HTMLVideoElement): VideoPort {
  let film: Film | null = null,
    source: AttachedVideo | undefined,
    version = 0,
    offset = 0;
  let resume = false,
    preloadFailed = false;
  let listener: ((event: VideoEvent) => void) | undefined;
  const emit = (type: Exclude<VideoEvent["type"], "progress">) => {
    if (film?.active) listener?.({ key: film.key, owner: film.owner, type });
  };
  const failed = () => {
    if (!film?.active) preloadFailed = true;
    else emit("failed");
  };
  function paused() {
    if (!document.hidden && v.paused && !v.ended && !v.error) emit("blocked");
  }
  async function play(reload = false) {
    if (!film?.active || !source) return;
    if (source.unsupported) {
      emit("unsupported");
      return;
    }
    const ticket = ++version;
    emit("waiting");
    if (reload || preloadFailed) {
      preloadFailed = false;
      source.reload();
    }
    try {
      if (source.ready) await source.ready;
      if (ticket !== version || document.hidden) return;
      await v.play();
    } catch (error) {
      if (ticket !== version || document.hidden) return;
      if (error instanceof DOMException && error.name === "NotAllowedError") {
        if (film.owner === "startup" && !v.muted) {
          v.muted = true;
          try {
            await v.play();
            return;
          } catch {
            if (ticket !== version) return;
          }
        }
        emit("blocked");
      } else if (error instanceof DOMException && error.name === "AbortError" && v.paused && !v.error)
        paused();
      else failed();
    }
  }
  function visibility() {
    if (!film?.active) return;
    if (document.hidden) {
      resume = !v.paused && !v.ended;
      if (resume) {
        version++;
        v.pause();
      }
    } else if (resume) {
      resume = false;
      void play();
    } else paused();
  }
  function progress() {
    if (v.currentTime > 0) offset = v.currentTime;
    if (!film?.active || v.ended || v.error) return;
    const r = v.buffered,
      i = r.length - 1;
    listener?.({
      key: film.key,
      owner: film.owner,
      type: "progress",
      progress: {
        seconds: v.currentTime,
        duration: v.duration,
        rate: v.playbackRate,
        paused: v.paused,
        seeking: v.seeking,
        lastRange: i < 0 ? undefined : [r.start(i), r.end(i)],
      },
    });
  }
  let events: AbortController | undefined;
  function set(next: Film | null) {
    if (!next || film?.key !== next.key || film.owner !== next.owner || film.id !== next.id) {
      version++;
      events?.abort();
      film = null;
      if (source) {
        v.pause();
        source.destroy();
        source = undefined;
      }
      if (!next) return;
      offset = 0;
      preloadFailed = false;
      film = { ...next, active: false };
      events = new AbortController();
      const options = { signal: events.signal };
      document.addEventListener("visibilitychange", visibility, options);
      v.addEventListener("error", failed, options);
      v.addEventListener("pause", paused, options);
      v.addEventListener("playing", () => emit("playing"), options);
      v.addEventListener("waiting", () => emit("waiting"), options);
      v.addEventListener("ended", () => emit("ended"), options);
      v.addEventListener("timeupdate", progress, options);
      v.addEventListener(
        "loadedmetadata",
        () => {
          if (offset > 0) v.currentTime = Math.min(offset, Math.max(0, v.duration - 0.1));
        },
        options,
      );
      const lifetime = events.signal;
      source = attachVideoSource(v, next.id, () => {
        if (!lifetime.aborted) failed();
      });
    }
    if (film.active === next.active) return;
    film = next;
    if (!next.active) {
      version++;
      v.pause();
      return;
    }
    resume = document.hidden;
    if (!resume) void play();
  }
  return {
    set,
    listen(fn) {
      listener = fn;
      return () => {
        listener = undefined;
      };
    },
    command(key, op) {
      if (!film?.active || key !== film.key) return;
      if (op === "skip") emit("ended");
      else if (op === "pause") {
        version++;
        v.pause();
      } else void play(op === "retry");
    },
  };
}
