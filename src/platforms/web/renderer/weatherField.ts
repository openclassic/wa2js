import { WeatherField as Simulation } from "../../../engine/render/weatherField.ts";
import type { Weather } from "../../../engine/core/weather.ts";
import type { Manifest } from "../../../engine/data/manifest.ts";
import type { Paint } from "../../../engine/ports/stage.ts";
import { lookup } from "./textures.ts";
import { paintItems } from "./drawOverlays.ts";

export class WeatherField {
  private field: Simulation;
  constructor(state: Weather, animated: boolean, m: Manifest, scope: string) {
    this.field = new Simulation(state, animated, m, scope, Math.random() * 2 ** 32);
  }
  get state() {
    return this.field.state;
  }
  snapshot() {
    return this.field.snapshot();
  }
  above(ctx: CanvasRenderingContext2D, frames: number, split: boolean) {
    const items: Paint[] = [];
    this.field.above(items, lookup, frames, split);
    paintItems(ctx, items);
  }
  behind(ctx: CanvasRenderingContext2D, frames: number, copy = false) {
    const items: Paint[] = [];
    this.field.behind(items, lookup, frames, copy);
    paintItems(ctx, items);
  }
}
