import type { Persistence } from "../persistence/index.ts";
import type { SessionPorts } from "../ports/runtime.ts";
import type { SaveBlob } from "../core/save.ts";
import type { Manifest } from "../core/media.ts";
import type { GameAction } from "../core/actions.ts";
import type { EncodedImage } from "../ports/storage.ts";
export const staleMessage = "存档资料已在其他页面更换，请重新加载本页后再保存。";
interface Options {
  replay?: boolean;
  stale?(value: boolean): void;
  scene?(id: string): void;
  capture?(): Promise<EncodedImage | undefined>;
  scenery?(point: SaveBlob): void;
}
export function sessionProgress(db: Persistence, manifest: Manifest, options: Options = {}) {
  const owner = db.progressSession();
  const replay = !!options.replay;
  const releaseReplay = replay ? db.lockReplay() : undefined;
  const unbind = db.bindReading(owner);
  function current() {
    const valid = owner >= 0 && owner === db.progressSession();
    options.stale?.(!valid);
    return valid;
  }
  const ports: Partial<SessionPorts> = { flags: db.gameFlags, hasRead: db.hasRead, singleScene: replay };
  if (!replay)
    Object.assign(ports, {
      unlock: (flags) => {
        if (current()) db.unlock(flags, owner);
      },
      markRead: (runner) => {
        if (current()) db.markRead(runner);
      },
      noteChoice: (save) => (current() ? db.noteChoice(save) : undefined),
      noteSelection: (route, save, choice) => {
        if (current()) db.noteSelection(route, save, choice);
      },
      rememberChoice: (save, trail) => current() && db.rememberChoice(manifest, save, trail),
      clearChoice: () => {
        if (current()) db.clearPendingChoice();
      },
      autosave: (save, preserve) => {
        if (!current()) return false;
        options.scene?.(save.scene);
        return db.writeAuto(save, preserve);
      },
      updateOffset: (previous, next) =>
        db.readAuto()?.at !== previous.at || (current() && db.writeAuto(next)),
      save: (slot, point) => {
        if (!current()) throw new Error(staleMessage);
        if (!db.writeSave(slot, point)) return false;
        db.updateThumbnail(slot, point.at, options.capture);
        return true;
      },
      readQuick: () => (current() ? db.readQuick() : null),
      checkpoint: (point) => current() && db.writeCheckpoint(point),
      writeQuick: (point) => {
        if (!current() || !db.writeQuick(point)) return false;
        options.scenery?.(point);
        return true;
      },
    } satisfies Partial<SessionPorts>);
  return {
    ports,
    allows: (action: GameAction) => !replay || (action.type !== "quickSave" && action.type !== "quickLoad"),
    artwork(chapter: string, image: string) {
      if (!replay && current()) db.rememberArtwork(chapter, image);
    },
    suspend(snapshot: () => SaveBlob | null) {
      if (replay) return;
      const saved = snapshot();
      db.rememberTab(current() ? saved : null);
    },
    dispose() {
      unbind();
      releaseReplay?.();
    },
  };
}
