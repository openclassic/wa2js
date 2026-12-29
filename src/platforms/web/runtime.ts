import { createPersistence } from "../../engine/persistence/index.ts";
import { openValidation } from "./assets/validation.ts";
import { webStorage } from "./storage/index.ts";
import { blob } from "./storage/thumbnails.ts";
export const persistence = createPersistence(webStorage, openValidation);
export const {
  loadSettings,
  saveSettings,
  loadStartup,
  saveStartup,
  progressSession,
  gameFlags,
  unlock,
  readAuto,
  readQuick,
  readSave,
  rememberTab,
  resumeTab,
  checkpoints,
  writeCheckpoint,
  writeSave,
  writeQuick,
  writeAuto,
  hasSave,
  hasAnySave,
  latestSave,
  bindReading,
  hasRead,
  markRead,
  finishReading,
  visitedScene,
  journey,
  noteChoice,
  noteSelection,
  bindGallery,
  rememberArtwork,
  gallery,
  replayGroups,
  clearPendingChoice,
  rememberChoice,
  pendingChoice,
  deletedSaves,
  matchesSlot,
  renameSave,
  deleteSave,
  restoreDeleted,
  importSave,
  previousProfile,
  previewProfile,
  persistentProfileKeys,
  exportProfileSnapshot,
  backupProfile,
  discardThumbnail,
} = persistence;
export async function loadThumbnail(slot: number, at: string) {
  const image = await persistence.loadThumbnail(slot, at);
  if (image) return blob(image);
}
export * from "../../engine/persistence/keys.ts";
export { DEFAULT_SETTINGS, type Settings } from "../../engine/persistence/settings.ts";
export { isSave, exportSave } from "../../engine/persistence/saveSchema.ts";
export {
  cursorAt,
  resumeIndex,
  resumeSpeaker,
  validateReturnStack,
  type SaveMeta,
  type SaveBlob,
  type HistoryLine,
} from "../../engine/core/save.ts";
export { passage } from "../../engine/core/text.ts";
export { activeJourney, pathTo, type Decision } from "../../engine/persistence/journey.ts";
export { SHELF_KEY, type Chapter, type Picture } from "../../engine/persistence/gallery.ts";
export type { PendingChoice } from "../../engine/persistence/pendingChoice.ts";
export { storageMessage, type DeletedSave } from "../../engine/persistence/manualSaves.ts";
export { PROFILE_LIMIT, type Preview } from "../../engine/persistence/profile.ts";
