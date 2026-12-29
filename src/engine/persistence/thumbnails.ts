import type { StoragePort, EncodedImage } from "../ports/storage.ts";
import type { createSlots } from "./slots.ts";
import { PROFILE_REVISION } from "./keys.ts";

export function createThumbnails(
  { durable, thumbnails }: StoragePort,
  { readSave }: ReturnType<typeof createSlots>,
) {
  let pending = Promise.resolve();
  const current = (slot: number, at: string, revision: string | null) =>
    durable.get(PROFILE_REVISION) === revision && readSave(slot)?.at === at;
  function discardThumbnail(slot?: number) {
    pending = pending.then(() => thumbnails?.discard(slot)).catch(() => {});
  }
  // Start copying the live frame now. Serialize cache operations in save order.
  function updateThumbnail(slot: number, at: string, capture?: () => Promise<EncodedImage | undefined>) {
    if (!thumbnails) return;
    try {
      const revision = durable.get(PROFILE_REVISION);
      const encoded = capture?.().catch(() => undefined);
      pending = pending
        .then(async () => {
          const image = await encoded;
          if (!current(slot, at, revision)) return;
          if (image) await thumbnails.put(slot, { revision, at, image });
          else await thumbnails.discard(slot);
        })
        .catch(() => {});
    } catch {
      discardThumbnail(slot);
    }
  }
  function loadThumbnail(slot: number, at: string) {
    const result = pending
      .then(async () => {
        const row = await thumbnails?.get(slot);
        if (row?.at === at && current(slot, at, row.revision)) return row.image;
      })
      .catch(() => undefined);
    pending = result.then(() => {});
    return result;
  }
  return { discardThumbnail, updateThumbnail, loadThumbnail };
}
