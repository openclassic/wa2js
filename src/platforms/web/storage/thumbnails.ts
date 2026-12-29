import type { ThumbnailStorePort, EncodedImage } from "../../../engine/ports/storage.ts";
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

function encode(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.78));
}

async function bytes(image: Blob): Promise<EncodedImage | undefined> {
  const mime = image.type;
  if (mime === "image/webp" || mime === "image/jpeg")
    return { mime, bytes: new Uint8Array(await image.arrayBuffer()) };
}
export function blob(image: EncodedImage) {
  return new Blob([image.bytes], { type: image.mime });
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
export async function capture(stage: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 180;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(stage, 0, 0, 320, 180);

  const webp = await encode(canvas, "image/webp").catch(() => null);
  const image = webp?.type === "image/webp" ? webp : await encode(canvas, "image/jpeg");
  return image ? bytes(image) : undefined;
}
