import { bytes } from "../encodedImage.ts";
function encode(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.78));
}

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
