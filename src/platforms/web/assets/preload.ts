import type { PreloadPort } from "../../../engine/ports/assets.ts";
import { scheduler } from "../scheduler.ts";
import { audio } from "../audio/audio.ts";
import {
  cachedImage,
  prepareSavedFrame,
  prepareSavedPreview,
  preloadImage,
  preloadPreview,
  preparedImages,
} from "../renderer/imageCache.ts";
import { watchPreload, permitsPreload, permitsConstrainedPreload, startupTransfer } from "./network.ts";
export const preloadPort: PreloadPort<AbortSignal> = {
  ...scheduler,
  audio,
  preloadImage,
  preloadPreview,
  preparedImages,
  cachedImage: (url) => !!cachedImage(url),
  prepareSavedFrame,
  prepareSavedPreview,
  watchPreload,
  permitsPreload,
  permitsConstrainedPreload,
  now: () => performance.now(),
  frame(run) {
    // Speculative media readiness does not require a display refresh.
    return scheduler.delay(50, run);
  },
  sample() {
    const resources = performance.getEntriesByType?.("resource");
    if (resources) return startupTransfer(resources as PerformanceResourceTiming[], location.origin);
  },
};
