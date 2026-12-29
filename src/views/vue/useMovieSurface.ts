import { shallowRef, watch } from "vue";
import type { Film, VideoEvent, VideoPort } from "../../engine/ports/video";
import { videoPolicy } from "../../engine/media/videoPolicy";
import { videoSurface } from "../../platforms/web/video/surface";
import { movieSkipped } from "./movieSkipped";

export function useMovieSurface(
  film: () => Film,
  onFinish: () => void,
  status: (event: VideoEvent) => void,
  buffered?: (ready: boolean, remainingMs: number) => void,
  skipOffline = () => true,
) {
  const player = shallowRef<HTMLVideoElement>();
  const policy = videoPolicy(onFinish, buffered);
  let port: VideoPort | undefined;
  watch(
    player,
    (_, __, cleanup) => {
      if (!player.value) return;
      const surface = (port = videoSurface(player.value));
      const dispose = surface.listen((event) => {
        if (!policy.receive(event)) return;
        if (event.type === "unsupported") {
          if (navigator.onLine !== false) movieSkipped();
          if (event.owner === "startup") status(event);
          else policy.finish();
        } else if (event.type === "failed" && navigator.onLine === false && skipOffline()) policy.finish();
        else status(event);
      });
      const stop = watch(
        film,
        (next) => {
          policy.set(next);
          surface.set(next);
        },
        { immediate: true, flush: "post" },
      );
      cleanup(() => {
        stop();
        dispose();
        policy.set(null);
        surface.set(null);
        port = undefined;
      });
    },
    { flush: "post" },
  );
  return {
    player,
    finish: policy.finish,
    command: (op: "play" | "pause" | "retry") => port?.command(film().key, op),
  };
}
