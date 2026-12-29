import { CalendarPlan } from "../../../engine/render/cards.ts";
import { CardLoad } from "./cardLoad.ts";
import { getImage } from "./imageCache.ts";
import { handle } from "./textures.ts";
import { paintItems } from "./drawOverlays.ts";
export class CalendarLayer extends CalendarPlan {
  private load = new CardLoad();

  constructor(...args: ConstructorParameters<typeof CalendarPlan>) {
    super(...args);
    for (const url of this.urls) if (url) getImage(url);
  }
  dispose() {
    this.load.dispose();
  }
  paints() {
    const images = this.urls.map((id) => (id ? getImage(id) : undefined));
    this.load.track(this.urls, images);
    return this.commands(images.map((image, i) => handle(this.urls[i] ?? "", image)));
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    paintItems(ctx, this.paints());
    ctx.restore();
  }
}
