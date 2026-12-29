import type { ThumbnailStorePort } from "../../../engine/ports/storage.ts";
import { blob, bytes } from "../encodedImage.ts";
const table = "manual";
type Thumbnail = { revision: string | null; at: string; image: Blob };

function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open("wa2.thumbnails", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(table);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(table, mode);
        tx.onabort = () => reject(tx.error);
        const request = run(tx.objectStore(table));
        tx.oncomplete = () => resolve(request.result);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export const thumbnails: ThumbnailStorePort = {
  async get(slot) {
    const row: Thumbnail | undefined = await transact("readonly", (store) => store.get(slot));
    if (!row) return;
    const image = await bytes(row.image);
    if (image) return { ...row, image };
  },
  async put(slot, row) {
    await transact("readwrite", (store) => store.put({ ...row, image: blob(row.image) }, slot));
  },
  async discard(slot) {
    await transact("readwrite", (store) => (slot === undefined ? store.clear() : store.delete(slot)));
  },
};
