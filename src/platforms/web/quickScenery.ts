import { tab } from "./storage/index.ts";
import { handle, localTexture } from "./renderer/textures.ts";
import { cachedImage, interimPlate, getImage } from "./renderer/imageCache";
import { sceneryPreview, type Manifest } from "./assets/manifest";
import type { SaveBlob } from "../../engine/core/save";

// One same-tab fallback for a cold quick load. Store only the source plate,
// never the visible canvas (which may include actors or a previous route).
// Raw pixels are immediately drawable even when the script is already cached.
const key = "wa2.quick-scenery.v1";
const width = 64,
  height = 36;
function surface() {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d")!;
}

export function rememberQuickScenery(manifest: Manifest, blob: SaveBlob) {
  try {
    const preview = sceneryPreview(manifest, blob.scene, blob.bg ?? blob.bgStems?.[0] ?? "");
    const image = preview && (cachedImage(preview.original) ?? cachedImage(preview.url));
    if (!preview || !image) return tab.remove(key);
    const ctx = surface();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width, height);
    const pixels = btoa(String.fromCharCode(...ctx.getImageData(0, 0, width, height).data));
    tab.set(key, JSON.stringify({ original: preview.original, pixels }));
  } catch {
    /* Optional cache, independent of the save itself. */
  }
}

export function quickScenery(original: string) {
  try {
    const stored = tab.get(key);
    if (!stored || stored.length > (width * height * 4 * 4) / 3 + 512) return;
    const row = JSON.parse(stored);
    if (row.original !== original) return;
    const pixels = atob(row.pixels);
    if (pixels.length !== width * height * 4) return;
    const ctx = surface();
    const data = ctx.createImageData(width, height);
    for (let i = 0; i < pixels.length; i++) data.data[i] = pixels.charCodeAt(i);
    ctx.putImageData(data, 0, 0);
    return { original, canvas: ctx.canvas };
  } catch {
    /* Storage disabled or corrupt. Use the normal preview. */
  }
}

export class RestorePreview {
  private local?: ReturnType<typeof quickScenery> | null;
  resolve(m: Manifest, scene: string, name: string, original: string, preload: boolean) {
    const preview = sceneryPreview(m, scene, name);
    if (!preview || preview.original !== original) return;
    const ready =
      cachedImage(original) ||
      cachedImage(preview.url) ||
      (preview.url !== original &&
        preload &&
        (m.losslessPlates?.includes(original) ? interimPlate(original) : getImage(preview.url)));
    if (ready) return handle(preview.url, ready);
    if (this.local === undefined) this.local = quickScenery(original) ?? null;
    if (this.local?.original === original) return localTexture(this.local.canvas, original);
  }
}
