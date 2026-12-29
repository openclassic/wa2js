import { InterludePlan } from "../../../engine/render/cards.ts";
import { CardLoad } from "./cardLoad.ts";
import { getImage } from "./imageCache.ts";
import { handle, lookup } from "./textures.ts";
import { paintItems, type CardWipe } from "./drawOverlays.ts";
export class InterludeLayer extends InterludePlan {
  private cardWipe?: CardWipe;
  private load = new CardLoad();
  loading = true;
  constructor(...args: ConstructorParameters<typeof InterludePlan>) {
    super(...args);
    for (const url of this.urls) if (url) getImage(url);
  }
  dispose() {
    this.cardWipe = undefined;
    this.load.dispose();
  }
  paints() {
    const images = this.urls.map((id) => (id ? getImage(id) : undefined));
    this.loading = this.load.track(this.urls, images);
    return this.commands(
      images.map((image, i) => handle(this.urls[i] ?? "", image)),
      lookup,
      this.loading,
    );
  }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.save();
    this.cardWipe = paintItems(ctx, this.paints(), undefined, this.cardWipe);
    ctx.restore();
  }
}
