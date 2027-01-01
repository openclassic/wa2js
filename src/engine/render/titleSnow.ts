import { nextPresentation } from "./cadence.ts";
import { titleSnow } from "../core/weather.ts";
import type { Manifest } from "../data/manifest.ts";
import type { Paint, Lookup } from "../ports/stage.ts";
import { WeatherParticles } from "./weatherParticles.ts";

export class TitleSnow {
  private particles: WeatherParticles;
  private field: ReturnType<typeof titleSnow>;
  private interval: number;
  private last = 0;
  private next = 0;
  constructor(light: boolean, seed: number) {
    this.particles = new WeatherParticles(undefined, seed);
    this.field = titleSnow(!light);
    this.interval = 1000 / (light ? 30 : 60);
  }
  resume() {
    this.last = this.next = 0;
  }
  sample(now: number, m: Manifest, lookup: Lookup) {
    const deadline = nextPresentation(now, this.next, this.interval);
    if (deadline === undefined) return;
    const elapsed = this.last ? now - this.last : 0;
    this.particles.advance(this.field, Math.min(6, (elapsed * 60) / 1000));
    const items: Paint[] = [];
    this.particles.emit(items, this.field, m, "root", lookup);
    this.next = deadline;
    this.last = now;
    return items;
  }
}
