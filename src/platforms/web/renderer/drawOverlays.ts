import type { Paint, Texture } from "../../../engine/ports/stage.ts";
import type { Manifest } from "../../../engine/data/manifest.ts";
import type { Layers } from "../../../engine/core/overlays.ts";
import * as overlays from "../../../engine/render/overlays.ts";
import { bitmap, handle, lookup } from "./textures.ts";
import { drawBlended } from "./blend.ts";
import { paintExposure } from "./paintExposure.ts";
import { Wipe } from "./transitions.ts";

export type CardWipe = { mask: Texture; reverse: boolean; wipe: Wipe };

export function paintItems(
  ctx: CanvasRenderingContext2D,
  items: Paint[],
  source?: (item: Extract<Paint, { op: "image" }>) => CanvasImageSource,
  previous?: CardWipe,
) {
  let active: CardWipe | undefined;
  const alpha = ctx.globalAlpha;
  for (const item of items) {
    switch (item.op) {
      case "overlay": {
        ctx.save();
        const [x, y] = item.pivot;
        if (item.scale !== 1) {
          ctx.translate(x, y);
          ctx.scale(item.scale, item.scale);
          ctx.translate(-x, -y);
        }
        drawBlended(ctx, item.blend, item.alpha, bitmap(item.tex), ...item.rect);
        ctx.restore();
        break;
      }
      case "particles": {
        const image = bitmap(item.tex),
          d = item.cells;
        for (let i = item.start, end = i + 9 * item.count; i < end; i += 9) {
          ctx.globalAlpha = (alpha * d[i + 8]) / 255;
          ctx.drawImage(image, d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6], d[i + 7]);
        }
        ctx.globalAlpha = alpha;
        break;
      }
      case "image": {
        const image = source ? source(item) : bitmap(item.tex);
        ctx.globalAlpha = item.alpha;
        if (item.dst.length === 2) ctx.drawImage(image, ...item.dst);
        else if (item.src) ctx.drawImage(image, ...item.src, ...item.dst);
        else ctx.drawImage(image, ...item.dst);
        ctx.globalAlpha = alpha;
        break;
      }
      case "exposure":
        paintExposure(ctx, item.rgb);
        break;
      case "fill":
        ctx.globalAlpha = item.alpha;
        ctx.fillStyle = item.color;
        ctx.fillRect(...item.dst);
        ctx.globalAlpha = alpha;
        break;
      case "label":
        ctx.globalAlpha = item.alpha;
        ctx.fillStyle = "#1c3862";
        ctx.font = "italic 40px Georgia, serif";
        ctx.fillText(item.text, ...item.at);
        ctx.globalAlpha = alpha;
        break;
      case "masked": {
        const { mask } = item;
        const reverse = !!(item.code & 256);
        active =
          previous?.mask === mask && previous.reverse === reverse
            ? previous
            : { mask, reverse, wipe: new Wipe(bitmap(mask), reverse ? 256 : 0) };
        active.wipe.paint(ctx, bitmap(item.tex), item.amount, item.delta);
        break;
      }
    }
  }
  return active;
}

// Standalone entry points for atlas and geometry probes.
export function drawRain(ctx: CanvasRenderingContext2D, m: Manifest, scope: string, ms: number) {
  const items: Paint[] = [];
  const ready = overlays.drawRain(items, lookup, m, scope, ms);
  paintItems(ctx, items);
  return ready;
}
export function prepareOverlays(m: Manifest, scope: string, layers: Layers) {
  return overlays
    .prepareOverlays(m, scope, layers, lookup)
    .map(({ image, ...rest }) => ({ ...rest, image: image && bitmap(image) }));
}
export function drawOverlays(
  ctx: CanvasRenderingContext2D,
  m: Manifest,
  stack: ReturnType<typeof prepareOverlays>,
  now: number,
  animated: boolean,
) {
  const items: Paint[] = [];
  const moving = overlays.drawOverlays(
    items,
    m,
    stack.map((s) => ({ ...s, image: handle(s.url ?? "", s.image) })),
    now,
    animated,
  );
  paintItems(ctx, items);
  return moving;
}
