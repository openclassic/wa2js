import { mountSnow } from "../../../platforms/web/renderer/titleSnow";
export { loadThumbnail, type SaveBlob } from "../../../platforms/web/runtime";
export { sceneryPreview, type Manifest } from "../../../engine/data/manifest";
export { unavailableThumbnail } from "../../../platforms/web/renderer/imageCache";
export function useSnow(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  return ctx ? mountSnow(ctx) : () => {};
}
export function copyPreview(target: HTMLCanvasElement, src: HTMLCanvasElement) {
  target.getContext("2d")?.drawImage(src, 0, 0, 1280, 720);
}
