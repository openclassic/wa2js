import { TitleBgmController } from "../../../engine/media/titleBgm.ts";
import { audio } from "./audio.ts";

// Called directly by the capture-phase gesture handlers.
export function createTitleBgm() {
  return new TitleBgmController({
    state: () => audio.state(),
    playBgm: (...args) => audio.playBgm(...args),
    stop: (key, ms) => audio.stop(key, ms),
    resume: () => audio.unlock(),
  });
}
