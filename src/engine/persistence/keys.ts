export const SET_KEY = "wa2.settings";
export const SAVE_KEY = "wa2.save.";
export const AUTO_KEY = "wa2.save.auto";
export const QUICK_KEY = "wa2.save.quick";
export const PAGE_SIZE = 6;
export const PAGE_COUNT = 10;
export const MANUAL_KEYS = Array.from({ length: PAGE_SIZE * PAGE_COUNT }, (_, i) => SAVE_KEY + i);
export const NOTE_LENGTH = 48;
export const DELETED_KEY = "wa2.deleted.v1";
export const DELETED_LIMIT = 3;
export const slotId = (id: number) => Number.isSafeInteger(id) && id >= 0 && id < MANUAL_KEYS.length;
export const TAB_KEY = "wa2.resume";
export const BACKUP_LIMIT = 8;
export const BACKUPS = "wa2.checkpoints";
// The revision belongs to this browser. Profiles and individual saves
// never export it. A restored profile may have exactly the same flags.
export const PROFILE_REVISION = "wa2.profile-revision";
export const FLAGS = "wa2.flags";
