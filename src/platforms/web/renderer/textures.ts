import type { Texture, Lookup } from "../../../engine/ports/stage.ts";
import { getImage, interimPlate, chapterPreview } from "./imageCache.ts";

// Retained recipes pin exactly their decoded inputs. A re-decode of the
// same URL gets a new handle even while a frozen blend retains its ancestor.
const handles = new WeakMap<HTMLImageElement, Texture>();
const pixels = new WeakMap<Texture, HTMLImageElement>();
let generation = 0;
export function handle(id: string, image: HTMLImageElement | null | undefined) {
  if (!image) return image;
  const found = handles.get(image);
  if (found) return found;
  const tex = {
    id,
    generation: ++generation,
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
  handles.set(image, tex);
  pixels.set(tex, image);
  return tex;
}
export function bitmap(tex: Texture) {
  const image = pixels.get(tex);
  if (!image) throw Error("Unknown texture " + tex.id);
  return image;
}
export const lookup: Lookup = (id) => handle(id, getImage(id));
export const interim: Lookup = (id) => handle(id, interimPlate(id));
export const chapter: Lookup = (id) => handle(id, chapterPreview(id));

const local = new WeakMap<Texture, HTMLCanvasElement>();
export function localTexture(canvas: HTMLCanvasElement, id: string) {
  const tex = { id, width: canvas.width, height: canvas.height, generation: ++generation };
  local.set(tex, canvas);
  return tex;
}
export function previewSource(tex: Texture) {
  return local.get(tex) ?? bitmap(tex);
}
