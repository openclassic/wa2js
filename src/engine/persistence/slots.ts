import type { StoragePort } from "../ports/storage.ts";
import { isQuota, type KeyValuePort } from "../ports/storage.ts";
import type { SaveBlob } from "../core/save.ts";
import { plainHistory } from "../core/rewind.ts";
import { AUTO_KEY, QUICK_KEY, MANUAL_KEYS, slotId, TAB_KEY, BACKUPS, BACKUP_LIMIT } from "./keys.ts";
import { isSave } from "./saveSchema.ts";
export function createSlots(host: StoragePort) {
  const { durable, tab, changed: notifyStorageChange } = host;
  function read(key: string): SaveBlob | null {
    try {
      const blob = JSON.parse(durable.get(key) ?? "null");
      return isSave(blob) ? blob : null;
    } catch {
      return null;
    }
  }

  const readAuto = () => read(AUTO_KEY);
  const readQuick = () => read(QUICK_KEY);
  const readSave = (slot: number) => (slotId(slot) ? read(MANUAL_KEYS[slot]) : null);

  // Keep a tab-specific snapshot when leaving the page. A shared link should still
  // start at the beginning of its scene even if the device has an existing save.
  function persist(storage: KeyValuePort, key: string, blob: SaveBlob) {
    try {
      storage.set(key, JSON.stringify(blob));
    } catch (error) {
      if (!(isQuota(error) && blob.history?.some((h) => h.stop))) throw error;
      // Keep all text, replay links and the actual save if only the optional
      // rewind window no longer fits. The in-memory points remain unchanged.
      storage.set(key, JSON.stringify({ ...blob, history: plainHistory(blob.history) }));
    }
  }
  function rememberTab(save: SaveBlob | null) {
    try {
      if (save) persist(tab, TAB_KEY, save);
      else tab.remove(TAB_KEY);
    } catch {
      /* local autosave remains the fallback */
    }
  }

  function resumeTab(scene: string): SaveBlob | null {
    const navigation = host.navigation?.();
    if (navigation !== "reload" && navigation !== "back_forward") return null;
    try {
      const blob = JSON.parse(tab.get(TAB_KEY) ?? "null");
      if (isSave(blob) && blob.scene === scene) return blob;
    } catch {
      /* local fallback */
    }
    const saved = readAuto();
    return saved?.scene === scene ? saved : null;
  }

  function checkpoints(): SaveBlob[] {
    try {
      const list = JSON.parse(durable.get(BACKUPS) ?? "[]");
      return Array.isArray(list) ? list.filter(isSave).slice(0, BACKUP_LIMIT) : [];
    } catch {
      return [];
    }
  }

  function deleteAuto(expected: SaveBlob) {
    if (JSON.stringify(readAuto()) !== JSON.stringify(expected)) throw new Error("存档已变更，请重新选择。");
    durable.remove(AUTO_KEY);
    rememberTab(null);
    notifyStorageChange("auto", AUTO_KEY);
  }

  function deleteCheckpoint(expected: SaveBlob) {
    const list = checkpoints();
    const snapshot = JSON.stringify(expected);
    const index = list.findIndex((save) => JSON.stringify(save) === snapshot);
    if (index < 0) throw new Error("存档已变更，请重新选择。");
    list.splice(index, 1);
    if (list.length) durable.set(BACKUPS, JSON.stringify(list));
    else durable.remove(BACKUPS);
    notifyStorageChange("auto", BACKUPS);
  }

  function sameStop(a: SaveBlob, b: SaveBlob) {
    return (
      a.scene === b.scene &&
      a.scope === b.scope &&
      a.idx === b.idx &&
      a.paragraph === b.paragraph &&
      a.readOffset === b.readOffset &&
      JSON.stringify(a.route) === JSON.stringify(b.route)
    );
  }

  function archive(blob: SaveBlob, fromAuto = false) {
    const prior = checkpoints();
    // Quick load has already captured the live clock, audio and viewport.
    // Replacing the autosave must not roll that snapshot back to line entry.
    if (fromAuto && prior[0] && prior[0].at >= blob.at && sameStop(prior[0], blob)) return;
    const rest = prior.filter((b) => !sameStop(b, blob));
    const next = [blob, ...rest.slice(0, BACKUP_LIMIT - 1)];
    try {
      durable.set(BACKUPS, JSON.stringify(next));
    } catch (error) {
      if (!isQuota(error)) throw error;
      durable.set(BACKUPS, JSON.stringify(next.map((s) => ({ ...s, history: plainHistory(s.history) }))));
    }
  }

  // A full backup list can rotate successfully even when the new slot does not
  // fit. Keep the oldest checkpoint in that case as no overwrite took place.
  function persistWithBackup(key: string, blob: SaveBlob, previous: SaveBlob | null) {
    if (!previous) return persist(durable, key, blob);
    const before = durable.get(BACKUPS);
    archive(previous, key === AUTO_KEY);
    try {
      persist(durable, key, blob);
    } catch (error) {
      if (before === null) durable.remove(BACKUPS);
      else durable.set(BACKUPS, before);
      throw error;
    }
  }

  function writeCheckpoint(blob: SaveBlob): boolean {
    try {
      if (!isSave(blob)) return false;
      archive(blob);
      notifyStorageChange("auto", BACKUPS);
      return true;
    } catch {
      return false;
    }
  }

  function writeSlot(key: string, blob: SaveBlob, notify = true): boolean {
    try {
      if (!isSave(blob)) return false;
      const previous = read(key);
      if (!previous && durable.get(key) !== null) return false;
      const next = previous?.note && blob.note === undefined ? { ...blob, note: previous.note } : blob;
      persistWithBackup(key, next, previous);
      if (notify) notifyStorageChange("manual", key);
      return true;
    } catch {
      return false;
    }
  }

  const writeSave = (slot: number, blob: SaveBlob, notify = true) =>
    slotId(slot) && writeSlot(MANUAL_KEYS[slot], blob, notify);
  const writeQuick = (blob: SaveBlob) => writeSlot(QUICK_KEY, blob);

  function writeAuto(blob: SaveBlob, preserve = false): boolean {
    try {
      if (!isSave(blob)) return false;
      const old = readAuto();
      const backup =
        old &&
        (old.scene !== blob.scene || ((preserve || old.cursor?.kind === "choice") && !sameStop(old, blob)));
      persistWithBackup(AUTO_KEY, blob, backup ? old : null);
      notifyStorageChange("auto", AUTO_KEY);
      return true;
    } catch {
      return false;
    }
  }

  function hasSave(slot: number): boolean {
    return readSave(slot) !== null;
  }

  /** True when any manual slot holds a save (the title 读档 gate). */
  function hasAnySave(): boolean {
    return MANUAL_KEYS.some((_, s) => readSave(s) !== null);
  }

  /** The most recently written manual save, by its `at` timestamp. */
  function latestSave(): SaveBlob | null {
    let best: SaveBlob | null = null;
    for (let s = 0; s < MANUAL_KEYS.length; s += 1) {
      const sv = readSave(s);
      if (sv && (!best || (Date.parse(sv.at) || 0) > (Date.parse(best.at) || 0))) best = sv;
    }
    return best;
  }

  return {
    readAuto,
    readQuick,
    readSave,
    rememberTab,
    resumeTab,
    checkpoints,
    deleteAuto,
    deleteCheckpoint,
    writeCheckpoint,
    writeSave,
    writeQuick,
    writeAuto,
    hasSave,
    hasAnySave,
    latestSave,
  };
}
