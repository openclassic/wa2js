import { calendarFace, calendarPose, calendarFiles, type CalendarCard } from "../core/calendar.ts";
import { exposureRGB } from "../core/exposure.ts";
import { interludePlan, logoPose } from "../core/interludeScript.ts";
import { WeatherField } from "./weatherField.ts";

import { alphaAt, offset } from "./transitions.ts";
import { cardFiles, type Manifest } from "../data/manifest.ts";
import type { Paint, Rect, Texture, Lookup } from "../ports/stage.ts";
const frameMs = 1000 / 60;
const opacity = (v: number) => alphaAt(Math.min(1, Math.max(0, v))) / 255;

/** CATCH is a blocking subroutine. Its clock, sound, wipe buffers and
 * particle field exist only for this call and never enter a save slot. */
export class InterludePlan {
  private readonly plan: ReturnType<typeof interludePlan>;
  readonly urls: (string | null)[];
  private readonly snow?: WeatherField;
  private elapsed = 0;
  private snowTime = 0;
  private cardTick?: number;
  private sounded = false;
  constructor(label: number, manifest: Manifest, scope: string, seed = 1) {
    this.plan = interludePlan(label);
    this.urls = cardFiles(label, manifest, scope);
    if (this.plan.weather) this.snow = new WeatherField(this.plan.weather, true, manifest, scope, seed, true);
  }

  advance(ms: number, cardTick?: number) {
    this.cardTick = cardTick;
    this.elapsed += ms;
    if (!this.sounded && this.elapsed + 1e-7 >= this.plan.soundAt * frameMs) {
      this.sounded = true;
      return this.plan.sound;
    }
  }

  commands(images: (Texture | null | undefined)[], lookup: Lookup, loading: boolean) {
    const out: Paint[] = [];
    const fill = (color: string, alpha = 1) => out.push({ op: "fill", color, dst: [0, 0, 1280, 720], alpha });
    const p = this.plan;
    // Label 0 enters from a white plate. Hold that initial exposure
    // while the logo textures decode, even when the base stage is black.

    if (loading) {
      fill(p.kind === "logo" && p.enter.from === 255 ? "#fefefe" : "#000");
      return out;
    }
    const frame = this.cardTick !== undefined && p.kind === "sky" ? this.cardTick : this.elapsed / frameMs;
    const place = (i: number, x: number, y: number, alpha: number, w?: number, h?: number) => {
      const img = images[i];
      if (!img?.width || alpha <= 0) return;

      out.push({ op: "image", tex: img, alpha, dst: [x, y, w ?? img.width, h ?? img.height] });
    };
    const ticks = Math.max(0, (this.cardTick ?? frame) - p.snowAt);
    const dt = ticks - this.snowTime;
    this.snowTime = ticks;

    fill("black");
    if (p.kind === "logo") {
      if (frame < p.clearAt) {
        if (frame >= p.snowAt) this.snow!.behind(out, lookup, dt);
        const { alpha, x, y, a, b } = logoPose(this.elapsed - p.timerAt * frameMs);
        // Equal priority: higher object IDs are drawn first.
        // Width and height are truncated independently into integer
        // locals L22 / L7 before the script positions the lower edge.
        const height = Math.trunc(256 * a);
        place(3, 129, 243, alpha, Math.trunc(512 * b), Math.trunc(256 * b));
        place(2, 186, 224 - height, alpha, Math.trunc(512 * a), height);
        place(1, 167, y, alpha);
        place(0, x, 237, alpha);
        if (frame >= p.snowAt) this.snow!.above(out, lookup, dt, true);
        const leaving = frame >= p.fadeAt;
        const start = leaving ? p.fadeAt : p.enterAt;
        const cue = leaving ? p.exit : p.enter;
        out.push({
          op: "exposure",
          rgb: frame < start ? [cue.from, cue.from, cue.from] : exposureRGB(cue, (frame - start) * frameMs),
        });
      }
    } else if (frame >= p.start && frame < p.fadeAt + p.fadeFrames) {
      // The B updater draws its first step on dispatch. In code 1
      // the render target and the final composite both apply alpha.
      const phase = (frame - p.wipeAt + 1) / p.wipeFrames;
      if (phase < 1) place(0, 0, 0, p.enter ? 1 : opacity((frame - p.start + 1) / 120) ** 2);
      const second = images[1];

      if (phase >= 1 && second) out.push({ op: "image", tex: second, dst: [0, 0], alpha: 1 });
      else if (phase > 0 && second) {
        const mask = images[2];
        if (mask)
          out.push({
            op: "masked",
            tex: second,
            mask,
            code: p.code,
            amount: phase,
            delta: offset(phase),
          });
        else out.push({ op: "image", tex: second, dst: [0, 0], alpha: opacity(phase) });
      }
      this.snow?.above(out, lookup, dt, false);
      if (p.enter) out.push({ op: "exposure", rgb: exposureRGB(p.enter, this.elapsed - p.start * frameMs) });
      if (frame >= p.fadeAt) fill("black", opacity((frame - p.fadeAt + 1) / p.fadeFrames) ** 2);
    }
    return out;
  }
}

// The two date sheets and the background share one script clock. When
// the network is late, the local date stays readable at the current pose.
export class CalendarPlan {
  private readonly face: ReturnType<typeof calendarFace>;
  readonly urls: string[];
  private elapsed = 0;
  readonly stamp: string;
  constructor(card: CalendarCard) {
    this.face = calendarFace(card);
    this.stamp = this.face.label;
    this.urls = calendarFiles(card.scene, this.face.weekday !== undefined);
  }
  advance(ms: number): undefined {
    this.elapsed += ms;
  }
  get frame() {
    return Math.floor((this.elapsed * 60) / 1000 + 1e-7);
  }

  commands(sheets: (Texture | null | undefined)[]) {
    const out: Paint[] = [];
    const back = sheets[sheets.length - 1];
    const pose = calendarPose(this.frame);
    const { weekday, date } = this.face;

    if (back) out.push({ op: "image", tex: back, alpha: pose.plate, dst: [0, 0, 1280, 720] });
    else out.push({ op: "fill", color: "#ecf7ff", dst: [0, 0, 1280, 720], alpha: pose.plate });
    // The rules have independent geometry. Both extend at the speed of
    // the horizontal rule, then move off the right and bottom edges.
    if (pose.length && pose.offset < 1280) {
      for (const dst of [
        [167, pose.offset, 1, pose.length],
        [pose.offset, 235, pose.length, 1],
      ] as Rect[])
        out.push({ op: "fill", color: "rgb(42,74,166)", dst, alpha: 128 / 255 });
    }
    const ink = (tex: Texture, ...rect: [...Rect, ...Rect]) =>
      out.push({
        op: "image",
        tex,
        src: [rect[0], rect[1], rect[2], rect[3]],
        dst: [rect[4], rect[5], rect[6], rect[7]],
        alpha: pose.ink,
      });
    const { x, y } = pose;
    const sheet = sheets[0];
    if (sheet && (weekday === undefined || sheets[1])) {
      const digit = (value: number, dx: number) => ink(sheet, value * 40, 0, 40, 48, x + dx, y, 40, 48);
      const [, month, day] = date.split("/").map(Number);
      if (month >= 10) digit(Math.floor(month / 10), 0);
      digit(month % 10, 40);
      ink(sheet, 440, 0, 32, 48, x + 80, y, 32, 48);
      digit(day < 10 ? day : Math.floor(day / 10), 112);
      if (day >= 10) digit(day % 10, 152);
      if (weekday !== undefined) ink(sheets[1]!, weekday * 104, 0, 104, 32, x + 200, y + 16, 104, 32);
    } else {
      out.push({ op: "label", text: this.stamp.split("年")[1], at: [x, y + 41], alpha: pose.ink });
    }
    return out;
  }
}
