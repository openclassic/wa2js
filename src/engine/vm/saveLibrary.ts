import type { Persistence } from "../persistence/index.ts";
import type { SaveBlob } from "../core/save.ts";
import { PAGE_COUNT, PAGE_SIZE, MANUAL_KEYS } from "../persistence/keys.ts";
import { storageMessage } from "../persistence/manualSaves.ts";
import { snapshot } from "./common.ts";
import { completion } from "../core/endings.ts";
export type LibraryMode = "save" | "load" | "journey";
interface LibraryProps {
  save?: (slot: number) => boolean;
  onAutoDeleted?: () => void;
  mode: LibraryMode;
  load: (blob: SaveBlob) => void;
}
type Tab = "manual" | "quick" | "auto" | "journey" | "deleted";
type Edit = {
  id: number;
  slot: number;
  target: SaveBlob;
  action: "note" | "remove" | "overwrite" | "more" | "load";
};
export type LibraryAction =
  | { type: "tab"; tab: Tab }
  | { type: "page"; page: number }
  | { type: "cancel" }
  | { type: "external" }
  | { type: "edit"; slot: number; action: Edit["action"] }
  | { type: "save" | "load"; slot: number }
  | { type: "confirm"; id: number; note?: string }
  | { type: "undo"; index: number };
export function journeyModel(db: Persistence) {
  const { nodes, temporary } = db.journey();
  return { nodes, temporary, collection: completion(db.gameFlags(), nodes) };
}
export function saveLibrary(db: Persistence, props: LibraryProps, active = () => true) {
  let tab: Tab = props.mode === "journey" ? "journey" : "manual",
    page = 0;
  let editId = 0;
  const revision = db.progressSession();
  function scan() {
    const counts = Array<number>(PAGE_COUNT).fill(0);
    let recent: { slot: number; blob: SaveBlob } | undefined;
    const manual = MANUAL_KEYS.map((_, slot) => {
      const blob = db.readSave(slot);
      if (blob) {
        counts[Math.floor(slot / PAGE_SIZE)]++;
        if (!recent || (Date.parse(blob.at) || 0) > (Date.parse(recent.blob.at) || 0))
          recent = { slot, blob };
      }
      return blob;
    });
    return { index: { counts, recent }, manual, removed: db.deletedSaves() };
  }
  let data = scan();
  const writable = () => tab === "manual" && !!props.save && props.mode !== "load";
  if (!writable() && data.index.recent) page = Math.floor(data.index.recent.slot / PAGE_SIZE);
  function project() {
    const { manual, index, removed } = data;
    const first = tab === "manual" ? page * PAGE_SIZE : 0;
    const slots =
      tab === "manual"
        ? manual.slice(first, first + PAGE_SIZE)
        : tab === "quick"
          ? [db.readQuick()]
          : tab === "auto"
            ? [db.readAuto(), ...db.checkpoints()]
            : tab === "deleted"
              ? removed.map((x) => x.save)
              : [];
    const rows = slots.map((blob, i) => {
      const slot = first + i;
      const title =
        tab === "quick"
          ? "快速存档"
          : tab === "manual"
            ? "存档 " + String(slot + 1).padStart(2, "0")
            : tab === "deleted"
              ? "原存档 " + (removed[i].slot + 1)
              : i === 0
                ? "自动档"
                : "备份 " + i;
      return { slot, blob, title };
    });
    return { tab, page, index, removed: removed.map((item) => item.slot), rows, canWrite: writable() };
  }
  const clear = { edit: null as Edit | null, error: "", notice: "" };
  const state = snapshot({ ...project(), ...clear });
  function external() {
    data = scan();
    state.update({ ...project(), ...clear, notice: "其他标签页已更新存档。" });
  }
  function send(a: LibraryAction) {
    if (!active()) return false;
    if (a.type === "external") {
      external();
      return;
    }
    if (a.type === "cancel") return state.update(clear);
    if (a.type === "tab" || a.type === "page") {
      if (a.type === "tab") tab = a.tab;
      else if (Number.isInteger(a.page)) page = Math.min(PAGE_COUNT - 1, Math.max(0, a.page));
      return state.update({ ...project(), ...clear });
    }
    if (revision < 0 || revision !== db.progressSession()) return external();
    let notice = "";
    try {
      if (a.type === "undo") {
        const item = data.removed[a.index];
        if (!item) return;
        const slot = db.restoreDeleted(item);
        tab = "manual";
        page = Math.floor(slot / PAGE_SIZE);
        notice = "已恢复到存档 " + (slot + 1) + "。";
      } else {
        if (a.type === "confirm" && a.id !== state.read().edit?.id) return;
        const slot = a.type === "confirm" ? state.read().edit!.slot : a.slot;
        const row = state.read().rows.find((r) => r.slot === slot);
        if (!row || tab === "deleted") return;
        const target = row.blob;
        const action =
          a.type === "confirm" ? state.read().edit!.action : a.type === "edit" ? a.action : a.type;
        if (tab === "manual" && !db.matchesSlot(slot, target)) throw new Error("存档已变更，请重新选择。");
        const autoRemoval = tab === "auto" && action === "remove";
        if (tab !== "manual" && action !== "load" && action !== "more" && !autoRemoval) return;
        if ((action === "save" || action === "overwrite") && !writable()) return;
        if (target && a.type !== "confirm" && (a.type === "edit" || action === "save" || props.save)) {
          return state.update({
            ...clear,
            edit: { id: ++editId, slot, target, action: action === "save" ? "overwrite" : action },
          });
        }
        if (action === "load" && target) return props.load(target);
        if (action === "remove" && target) {
          if (tab === "manual") {
            db.deleteSave(slot, target);
            notice = "已删除存档 " + (slot + 1) + "。";
          } else if (slot === 0) {
            db.deleteAuto(target);
            props.onAutoDeleted?.();
            notice = "已删除自动档。";
          } else {
            db.deleteCheckpoint(target);
            notice = "已删除备份 " + slot + "。";
          }
        } else if (action === "note" && target && a.type === "confirm") {
          db.renameSave(slot, target, a.note ?? "");
          notice = a.note?.trim() ? "备注已保存。" : "备注已清除。";
        } else if (action === "save" || action === "overwrite") {
          if (!props.save?.(slot)) throw new Error("存档失败，请检查存储空间或权限。");
          notice = "已存档 " + (slot + 1);
        } else return;
      }
      data = scan();
      state.update({ ...project(), ...clear, notice });
      return true;
    } catch (e) {
      state.update({ error: storageMessage(e), notice: "" });
      return false;
    }
  }
  return { read: state.read, subscribe: state.subscribe, send };
}
export type SaveLibraryVM = ReturnType<ReturnType<typeof saveLibrary>["read"]>;

export function profileTransfer(db: Persistence, scenes: string[], active: () => boolean) {
  let id = 0,
    restore: (() => void) | undefined;
  function check(token: number) {
    if (token !== id || !active()) throw new Error("Expired profile preview");
  }
  return {
    previous: db.previousProfile,
    async backup() {
      const token = ++id;
      restore = undefined;
      const data = await db.backupProfile(scenes);
      check(token);
      return data;
    },
    async preview(raw: string) {
      const token = ++id;
      restore = undefined;
      const result = await db.previewProfile(raw, scenes);
      check(token);
      restore = result.restore;
      return { id: token, at: result.at, counts: result.counts, deleted: result.deleted };
    },
    apply(token: number) {
      check(token);
      if (!restore) throw new Error("Missing profile preview");
      id++;
      restore();
    },
    dispose() {
      id++;
      restore = undefined;
    },
  };
}
