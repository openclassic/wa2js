import { WeatherParticles as Simulation, type Pass } from "../../../engine/render/weatherParticles.ts";
import type { Weather } from "../../../engine/core/weather.ts";
import type { Manifest } from "../../../engine/data/manifest.ts";
import type { Paint } from "../../../engine/ports/stage.ts";
import { lookup } from "./textures.ts";
import { paintItems } from "./drawOverlays.ts";

export class WeatherParticles extends Simulation {
  draw(
    ctx: CanvasRenderingContext2D,
    w: Weather,
    dt: number,
    m: Manifest,
    scope: string,
    pass: Pass = "all",
  ) {
    const items: Paint[] = [];
    if (pass !== "front" && pass !== "copyBack") this.advance(w, dt);
    this.emit(items, w, m, scope, lookup, pass);
    paintItems(ctx, items);
  }
}
