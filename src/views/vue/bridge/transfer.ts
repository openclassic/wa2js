import { onExternal } from "../../../platforms/web/storage";
import { DELETED_KEY, PROFILE_REVISION, BACKUPS } from "../../../engine/persistence/keys";
import { exportSave } from "../../../engine/persistence/saveSchema";
import type { SaveBlob } from "../../../engine";
export type { SaveBlob };
export {
  PAGE_COUNT,
  PAGE_SIZE,
  NOTE_LENGTH,
  DELETED_LIMIT,
  BACKUP_LIMIT,
} from "../../../engine/persistence/keys";
export { PROFILE_LIMIT } from "../../../engine/persistence/profile";
export function watchSlots(refresh: () => void) {
  return onExternal(({ key }) => {
    if (key === null || key.startsWith("wa2.save.") || [DELETED_KEY, PROFILE_REVISION, BACKUPS].includes(key))
      refresh();
  });
}
export function downloadFile(name: string, data: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export const download = (blob: SaveBlob) =>
  downloadFile(`WA2-${blob.scene}-${blob.idx}.json`, exportSave(blob));
export const replaceProfile = () => window.location.replace(window.location.pathname);
