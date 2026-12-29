import type { StoragePort } from "../ports/storage.ts";
import type { SaveBlob } from "../core/save.ts";
import { isSave } from "./saveSchema.ts";
import { plainHistory } from "../core/rewind.ts";
import { StorageError, isQuota } from "../ports/storage.ts";
import type { createSlots } from "./slots.ts";
import { DELETED_KEY, DELETED_LIMIT, MANUAL_KEYS } from "./keys.ts";
export type DeletedSave = { slot: number; deletedAt: string; save: SaveBlob };
const changed = "存档已变更，请重新选择。";
const unavailable = "存储空间不足或没有写入权限，请先导出备份。";

export function validDeleted(value: unknown): value is DeletedSave[] {
  return (
    Array.isArray(value) &&
    value.length <= DELETED_LIMIT &&
    value.every(
      (d) =>
        !!d &&
        typeof d === "object" &&
        !Array.isArray(d) &&
        Object.keys(d).every((k) => ["slot", "deletedAt", "save"].includes(k)) &&
        Number.isSafeInteger(d.slot) &&
        d.slot >= 0 &&
        d.slot < MANUAL_KEYS.length &&
        typeof d.deletedAt === "string" &&
        d.deletedAt.length <= 32 &&
        Number.isFinite(Date.parse(d.deletedAt)) &&
        isSave(d.save),
    )
  );
}

function parseBin(raw: string | null) {
  const list: unknown = JSON.parse(raw ?? "[]");
  if (!validDeleted(list)) throw new Error("最近删除记录损坏，请先导出备份。");
  return list;
}

export function storageMessage(error: unknown) {
  return error instanceof Error && !(error instanceof StorageError) && !(error instanceof SyntaxError)
    ? error.message
    : unavailable;
}
export function createManualSaves(
  host: StoragePort,
  { readSave, writeSave }: ReturnType<typeof createSlots>,
  discardThumbnail: (slot: number) => void,
) {
  const { durable, changed: notifyStorageChange } = host;
  function deletedSaves() {
    try {
      return parseBin(durable.get(DELETED_KEY));
    } catch {
      return [];
    }
  }

  function matchesSlot(slot: number, expected: SaveBlob | null) {
    const key = MANUAL_KEYS[slot];
    if (!key) return false;
    return expected ? JSON.stringify(readSave(slot)) === JSON.stringify(expected) : durable.get(key) === null;
  }

  function renameSave(slot: number, expected: SaveBlob, note: string) {
    if (!matchesSlot(slot, expected)) throw new Error(changed);
    const next = { ...expected, note: note.trim() || undefined };
    if (!isSave(next)) throw new Error("备注格式无效。");
    // A note edit must preserve the original timestamp and consume no checkpoint.
    durable.set(MANUAL_KEYS[slot], JSON.stringify(next));
    notifyStorageChange("manual", MANUAL_KEYS[slot]);
  }

  function writeBin(list: DeletedSave[]) {
    if (!list.length) return durable.remove(DELETED_KEY);
    try {
      durable.set(DELETED_KEY, JSON.stringify(list));
    } catch (error) {
      if (!isQuota(error)) throw error;
      const compact = list.map((item) => ({
        ...item,
        save: { ...item.save, history: plainHistory(item.save.history) },
      }));
      durable.set(DELETED_KEY, JSON.stringify(compact));
    }
  }

  function deleteSave(slot: number, expected: SaveBlob) {
    if (!matchesSlot(slot, expected)) throw new Error(changed);
    const before = durable.get(DELETED_KEY);
    const previous = parseBin(before);
    const entry = { slot, deletedAt: host.now(), save: expected };
    // Copy before removing. A failed delete must never destroy the only copy.
    writeBin([entry, ...previous.slice(0, DELETED_LIMIT - 1)]);
    try {
      durable.remove(MANUAL_KEYS[slot]);
      discardThumbnail(slot);
      notifyStorageChange("manual", MANUAL_KEYS[slot]);
    } catch (error) {
      if (before === null) durable.remove(DELETED_KEY);
      else durable.set(DELETED_KEY, before);
      throw error;
    }
  }

  function restoreDeleted(entry: DeletedSave) {
    const list = parseBin(durable.get(DELETED_KEY));
    const i = list.findIndex((item) => JSON.stringify(item) === JSON.stringify(entry));
    if (i < 0) throw new Error(changed);
    const slot = matchesSlot(entry.slot, null)
      ? entry.slot
      : MANUAL_KEYS.findIndex((key) => durable.get(key) === null);
    if (slot < 0) throw new Error("手动存档已满，请先导出此存档。");
    if (!writeSave(slot, entry.save, false)) throw new Error(unavailable);
    list.splice(i, 1);
    try {
      writeBin(list);
    } catch (error) {
      durable.remove(MANUAL_KEYS[slot]);
      throw error;
    }
    notifyStorageChange("manual", MANUAL_KEYS[slot]);
    return slot;
  }

  return { deletedSaves, matchesSlot, renameSave, deleteSave, restoreDeleted };
}
