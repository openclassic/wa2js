import { offset } from "../../../engine/render/transitions.ts";
export { maskAlpha } from "../../../engine/render/transitions.ts";
function buffer(read = false) {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  return canvas.getContext("2d", { willReadFrequently: read })!;
}

/** Keep the shader's 1280 x 720 alpha grid even on narrow screens.
 * Averaging 2 x 2 before the shader erases sharp features of f0078/f0100.
 * Read the source once, with no per-frame pixel readback or uploads. */
export class Wipe {
  private pattern = buffer(true);
  private clipped = buffer();
  private inverted = true;

  constructor(source: HTMLImageElement, code: number) {
    this.build(source, code);
    this.pattern.canvas.addEventListener?.("contextrestored", () => this.build(source, code));
  }

  private build(source: HTMLImageElement, code: number) {
    this.inverted = true;
    this.pattern.globalCompositeOperation = "source-over";
    this.pattern.drawImage(source, 0, 0);
    const pixels = this.pattern.getImageData(0, 0, 1280, 720);
    const data = pixels.data;
    // The first half needs the complement of the shader input.
    for (let i = 0; i < data.length; i += 4) data[i + 3] = code & 256 ? data[i] : 255 - data[i];
    this.pattern.putImageData(pixels, 0, 0);
  }

  paint(
    ctx: CanvasRenderingContext2D,
    front: HTMLCanvasElement | HTMLImageElement,
    amount: number,
    delta = offset(amount),
  ) {
    if (amount <= 0) return;
    if (amount >= 1) {
      ctx.drawImage(front, 0, 0);
      return;
    }

    if (this.inverted !== delta < 0) {
      // Opaque source-out replaces mask alpha by its complement. Normally
      // only one flip, but seeking backwards across the midpoint works too.
      this.pattern.globalCompositeOperation = "source-out";
      this.pattern.fillRect(0, 0, 1280, 720);
      this.inverted = !this.inverted;
    }
    const layer = this.clipped;
    layer.globalCompositeOperation = "copy";
    layer.drawImage(this.pattern.canvas, 0, 0);
    // Canvas lighter saturates alpha at 1. For negative K, use the
    // identity max(0,A+K) = 1 - min(1, (1-A)+abs(K)).
    layer.globalCompositeOperation = "lighter";
    layer.globalAlpha = Math.abs(delta) / 255;
    layer.fillRect(0, 0, 1280, 720);
    layer.globalAlpha = 1;
    layer.globalCompositeOperation = this.inverted ? "source-out" : "source-in";
    layer.drawImage(front, 0, 0);
    ctx.drawImage(layer.canvas, 0, 0);
  }
}
