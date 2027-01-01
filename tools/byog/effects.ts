import { Operands, localSlot } from "../../src/engine/core/lscr.ts";
import { tokens } from "./native.ts";
import type { BnrRec } from "../../src/engine/core/types.ts";

const actors =
  "har kaz set koh izu mar - - - - tak ioo chi pap mam oto you tan shi tom sat hon nak say aco mih mhh ueh yos tan ham mat kiz suz saw miy yan".split(
    " ",
  );
export function numbers(w: number[], locals: Record<number, number> = {}) {
  // Fold numeric arguments using the VM's cell kinds. A local reference
  // stays on the stack until its index (operator 27) has been evaluated.
  const operands = new Operands();
  for (const { tag, arg, value } of tokens(w)) {
    if (tag === 5) operands.push(5, value, arg);
    if (tag === 2) {
      const table = arg >= 26 ? operands.floats : operands.ints;
      table[localSlot(arg, 0)] ??= locals[arg] ?? 0;
      operands.push(2, arg);
    }
    if (tag === 6) operands.operator(arg);
  }
  return Array.from({ length: operands.stack.length }, () =>
    Number(operands.pop().value),
  ).reverse();
}
const round = (n: number) => Number(n.toFixed(5));
export function effect(
  fn: number,
  w: number[],
  tod: number,
  locals: Record<number, number>,
): BnrRec | undefined {
  const [a, b, c, d, e, f, g, h, , , wait] = numbers(w, locals);
  switch (fn) {
    case 138:
      return { ev: "voice", chr: a, vol: b, loop: c, ch: d, id: e, group: -1 };
    case 139:
      return { ev: "voice", chr: a, id: b, group: c, vol: d, loop: e, ch: f };
    case 140:
      return { ev: "waitVoice", ch: a, interruptible: !!b };
    case 141:
      return { ev: "voiceStop", ch: b, fade: a };
    case 235:
      return { ev: "voiceVol", vol: a, fade: b, ch: c };
    case 158:
      return { ev: "bgm", track: a, fade: b, loop: c, vol: d };
    case 159:
      return { ev: "bgmStop", fade: a };
    case 161:
      return { ev: "bgmVol", vol: a, fade: b };
    case 164:
      return { ev: "se", id: a };
    case 165:
      return { ev: "seCh", ch: a, id: b, fade: c, loop: d, vol: e, mode: f };
    case 166:
      return { ev: "seChEnd", ch: a, fade: b };
    case 167:
      return { ev: "seVol", ch: a, vol: Math.trunc(b), fade: c };
    case 168:
      return { ev: "waitSe", ch: a, interruptible: !b };
    case 143:
    case 233:
      return { ev: "windowClose", novel: fn === 233, frames: a, wait: !!b };
    case 152:
      return { ev: "flash", attack: a, frames: b, rgb: [c, d, e] };
    case 153:
      return { ev: "exposure", frames: a, value: Math.trunc(b) };
    case 154:
    case 155: {
      const prefix = actors[a] ?? String(a),
        alpha = fn === 154 ? g : e;
      return {
        ev: "spr",
        show: true,
        prefix,
        slot: c,
        fade: fn === 154 ? f : 0,
        face: b % 1000,
        base: b - (b % 1000),
        file: prefix + String(b).padStart(6, "0") + ".tga",
        alpha: alpha === 256 ? undefined : alpha,
        priority: d || undefined,
        mode: fn === 154 && e ? e : undefined,
      };
    }
    case 156:
    case 157:
      return { ev: "spr", show: false, prefix: actors[a] ?? String(a), fade: fn === 156 ? c : 0 };
    case 173:
    case 229:
      return {
        ev: "weather",
        set: true,
        kind: a & 255,
        sx: b,
        sy: c,
        count: d,
        layer: e,
        mode: f,
        filled: !!(a & 256),
        variant: a & 3584 || undefined,
        depth: g,
      };
    case 174:
      return { ev: "weather", set: false, sx: a, sy: b, count: c, layer: d, mode: e };
    case 175:
      return { ev: "weatherStop" };
    case 150:
    case 231:
      return {
        ev: "shake",
        type: a & 255,
        strength: b,
        frames: c,
        direction: d,
        amount: e,
        flags: fn === 231 ? a & ~255 : undefined,
        wait: fn === 231 && !f ? false : undefined,
      };
    case 170:
      return { ev: "tod", v: a };
    case 171:
      return { ev: "chroma", v: a };
    case 210:
      return { ev: "pan", x: a, y: b, frames: c };
    case 211:
      return { ev: "scale", zoom: round(a), frames: c };
    case 213:
      return { ev: "waitCamera" };
    case 214:
      return { ev: "pauseCamera", paused: !!a, param: b };
    case 146:
    case 147:
    case 148:
    case 225:
    case 227: {
      const cg = fn === 148 || fn === 227;
      const r: BnrRec = { ev: "img", sprClear: fn !== 147, fade: d, transition: a };
      if (a >= 128 && e >= 1 && e <= 3) r.shader = e;
      if (b === -2) return r;
      r.layer = cg ? "grp" : "bak";
      const stem = (v: number) => (String(b) + v).padEnd(6, "0").slice(0, 6);
      if (!b) r.clear = true;
      else r.stems = cg ? ["v" + stem(c), stem(c)] : ["b" + String(b).padStart(4, "0") + c + tod];
      if (cg && w[9] === 2) r.alternateStems = ["v" + stem(c + 1), stem(c + 1)];
      if (fn >= 225) {
        if (!wait) r.wait = false;
        if (h === 10000) r.keepCamera = true;
        else Object.assign(r, { offsetX: f, offsetY: g, zoom: round(h) });
      } else if (w.includes(0x3fc00000)) Object.assign(r, { zoom: 1.5, offsetY: -100 });
      return r;
    }
    case 203:
      return { ev: "cal", y: a, m: b, d: c, dow: d, mode: e };
    case 194:
    case 236:
      return {
        ev: fn === 194 ? "wait" : "timedWait",
        ...(b ? { durationMs: a } : { frames: a }),
        interruptible: !c,
        ...(fn === 236 ? { allowInput: d === 1 } : {}),
      };
    case 220:
    case 221:
      return { ev: "novel", ero: fn === 221, flag: a };
  }
}
export function isVisual(fn: number, r: BnrRec) {
  return (
    [143, 152, 153, 156, 157, 171, 210, 211, 213, 214, 225, 227, 229, 231, 233, 236].includes(fn) ||
    (fn === 150 && r.type !== 1 && r.type !== 9) ||
    (r.ev === "img" && (!r.layer || r.zoom !== undefined))
  );
}

// Evaluate the two endpoints of native frame loops independently.
export class Layers {
  start: Record<number, number> = {};
  end: Record<number, number> = {};
  loop = 0;
  delay = 0;
  release = 0;
  sine = false;
  read(w: number[], text: string[]): BnrRec | undefined {
    const fn = w.at(-2) === 4 ? w.at(-1) : undefined;
    if (w[0] === 0 && w[1] === 5) this.loop = this.delay = 0;
    if (this.loop === 3200 && w[0] === 0 && w[1] === 2 && w[4] === 2 && w[5] === 8)
      this.delay = numbers(w.slice(11, -4), this.start)[0];
    if (w[0] === 2 && w.at(-2) === 6 && w.at(-1) === 0) {
      const key = w[1],
        rhs = w.slice(7, -2);
      if (key === 19 && rhs.length === 3) {
        this.start[19] = this.end[19] = this.end[8] = this.end[43] = rhs[2];
        this.start[8] = this.start[43] = this.loop = 0;
      } else if ([26, 29, 33, 44, 48, 49, 50].includes(key)) {
        const a = (this.start[key] = numbers(rhs, this.start)[0]),
          b = (this.end[key] = numbers(rhs, this.end)[0]);
        if (key === 48) this.sine = tokens(rhs).some((t) => t.tag === 2 && t.arg === 43);
        if (key === 26 && this.loop && rhs[1] === 4 && a > 128 && b <= 128)
          this.release = Math.round((this.loop * (a - 128)) / (a - b));
      }
    }
    if (this.loop && (fn === 3 || fn === 153)) {
      const rec = { ev: "overlayWait", frames: this.loop, release: this.release };
      this.loop = this.release = 0;
      return rec;
    }
    if (!fn || ![176, 177, 180, 185, 188, 190, 191].includes(fn)) return;
    const [slot, b, c, d, e, f, g] = tokens(w)
      .filter((t) => t.tag === 5)
      .map((t) => t.value);
    const r = { ev: "overlay", slot };
    if (fn === 176 || fn === 177)
      return {
        ...r,
        action: "show",
        name: text[w[4]].replace(/\.[^.]*$/, "").replace("牽煙", "湯煙"),
        z: b,
        atlas: fn === 177,
      };
    if (fn === 180) return { ...r, action: "hide" };
    if (fn === 185) {
      const delay = this.delay;
      this.delay = 0;
      if (w[6] === 2) {
        const timerMs = this.start[19];
        return {
          ...r,
          action: "fade",
          blend: 4,
          alpha: 0,
          delay: 0,
          frames: Math.floor(timerMs * 0.06),
          wait: true,
          timerMs,
        };
      }
      return { ...r, action: "fade", blend: b, alpha: c, frames: d, delay };
    }
    if (fn === 191) return { ...r, action: "scale", cx: b / c, cy: d / e, scale: f };
    if (fn === 188 && w[3] === 5) return { ...r, action: "anchor", x: b / c + d, y: e / f + g };
    const keys = fn === 190 ? [49, 50, 48, 33] : [49, 50],
      start = keys.map((k) => this.start[k]),
      target = keys.map((k) => this.end[k]);
    const frames = start.some((v, i) => v !== target[i]) ? (this.loop = this.start[19]) : 0;
    return { ...r, action: "move", start, target, frames, sine: fn === 190 && this.sine };
  }
}
