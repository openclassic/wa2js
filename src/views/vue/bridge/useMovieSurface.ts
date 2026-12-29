import { audio } from "../../../platforms/web/audio/audio";
import type { PlayController } from "../../../engine/app/playController";
import { inject, type InjectionKey, shallowRef, watch } from "vue";
import type { Film, VideoEvent, VideoPort } from "../../../engine/ports/video";
import { videoPolicy } from "../../../engine/media/videoPolicy";
import { videoSurface } from "../../../platforms/web/video/surface";
import { movieSkipped } from "./movieSkipped";

export const storyKey: InjectionKey<Pick<PlayController, "attachVideo" | "finishVideo">> = Symbol("story");
export function useMovieSurface(
  film: () => Film,
  onFinish: () => void,
  status: (event: VideoEvent) => void,
  buffered?: (ready: boolean, remainingMs: number) => void,
  skipOffline = () => true,
) {
  const player = shallowRef<HTMLVideoElement>();
  const policy = videoPolicy(onFinish, buffered);
  const story = inject(storyKey, null);
  const finish = () => (story ? story.finishVideo(film().key) : policy.finish());
  let port: VideoPort | undefined;
  watch(
    player,
    (_, __, cleanup) => {
      if (!player.value) return;
      const surface = (port = videoSurface(player.value));
      const receive = (event: VideoEvent) => {
        if (event.type === "unsupported") {
          if (navigator.onLine !== false) movieSkipped();
          if (event.owner === "startup") status(event);
          else finish();
        } else if (event.type === "failed" && navigator.onLine === false && skipOffline()) finish();
        else status(event);
      };
      if (story) {
        const detach = story.attachVideo(surface, film().key, receive);
        cleanup(() => {
          detach();
          port = undefined;
        });
        return;
      }
      const dispose = surface.listen((event) => {
        if (policy.receive(event)) receive(event);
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
    finish,
    command: (op: "play" | "pause" | "retry") => port?.command(film().key, op),
  };
}
export const duckMovie = (active: boolean) => audio.setBgmDuck(active);
