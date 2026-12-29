import type { StoragePort } from "../ports/storage.ts";
import type { OpenValidation } from "../ports/assets.ts";
import { INPUT_KEY } from "../core/inputPrefs.ts";
import { FLAGS, PROFILE_REVISION } from "./keys.ts";
import { createFlags } from "./flags.ts";
import { createSettings } from "./settings.ts";
import { createSlots } from "./slots.ts";
import { createReading } from "./reading.ts";
import { createJourney } from "./journey.ts";
import { createGallery } from "./gallery.ts";
import { createPendingChoice } from "./pendingChoice.ts";
import { createThumbnails } from "./thumbnails.ts";
import { createManualSaves } from "./manualSaves.ts";
import { createValidation } from "./saveValidation.ts";
import { createProfile } from "./profile.ts";

export function createPersistence(port: StoragePort, open: OpenValidation) {
  const host: StoragePort = {
    durable: port.durable,
    tab: port.tab,
    thumbnails: port.thumbnails,
    now: () => port.now(),
    randomBytes: (n) => port.randomBytes(n),
    navigation: () => port.navigation?.(),
    choiceNonce: () => port.choiceNonce?.(),
    setChoiceNonce: port.setChoiceNonce?.bind(port),
    changed(kind, key) {
      try {
        port.changed(kind, key);
      } catch {
        /* Observers cannot undo a committed write. */
      }
    },
  };
  const settings = createSettings(host);
  const flags = createFlags(host);
  const slots = createSlots(host);
  const reading = createReading(host, flags.progressSession);
  const journey = createJourney(host, flags.progressSession);
  const gallery = createGallery(host, flags.progressSession, reading.visitedScene, slots);
  const choice = createPendingChoice(host, journey.journey);
  const thumbnails = createThumbnails(host, slots);
  const manual = createManualSaves(host, slots, thumbnails.discardThumbnail);
  const validation = createValidation(open);
  const profile = createProfile(host, open, validation, {
    rememberTab: slots.rememberTab,
    clearPendingChoice: choice.clearPendingChoice,
    reloadInputPrefs: settings.reloadInputPrefs,
    discardThumbnail: thumbnails.discardThumbnail,
  });
  const replayLocks = new Set<symbol>();
  const dispose = port.subscribe?.(
    (key) => {
      if (key === INPUT_KEY || key === null) settings.reloadInputPrefs();
      if (replayLocks.size) return;
      if (key === FLAGS || key === PROFILE_REVISION || key === null) flags.unlock([]);
      reading.repairReading(key);
      journey.repairJourney(key);
    },
    () => {
      if (replayLocks.size) return;
      flags.unlock([]);
      reading.flushReading();
    },
  );
  return {
    ...settings,
    ...flags,
    ...slots,
    ...reading,
    ...journey,
    ...gallery,
    ...choice,
    ...thumbnails,
    ...manual,
    ...validation,
    ...profile,
    lockReplay() {
      const token = Symbol();
      replayLocks.add(token);
      return () => replayLocks.delete(token);
    },
    dispose,
  };
}
export type Persistence = ReturnType<typeof createPersistence>;
