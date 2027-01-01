import assert from "node:assert/strict";
import { tokens, lscr } from "./native.ts";
import { numbers, effect, isVisual, Layers } from "./effects.ts";
import type { Expr, Option, Scenario, Instruction, Interlude } from "../../src/engine/core/flow.ts";
import type { BnrRec } from "../../src/engine/core/types.ts";
import { binaryOps } from "../../src/engine/core/lscr.ts";
function expression(w: number[]): Expr {
  const stack: Expr[] = [];
  for (const { tag, arg, value } of tokens(w)) {
    if (tag === 5) stack.push(value);
    else if (tag === 1) stack.push(["g", arg]);
    else if (tag === 2) stack.push(["pick"]);
    else if (tag === 4 && arg === 198) stack.push(["flag", Number(stack.pop())]);
    else if (tag === 6 && arg === 27) stack.pop();
    else {
      if (tag === 6 && (arg === 23 || arg === 24)) {
        assert(stack.length);
        stack.push([arg === 23 ? "neg" : "not", stack.pop()!]);
        continue;
      }
      const op = binaryOps[arg - 8];
      assert(tag === 6 && op && stack.length >= 2, String(w));
      const b = stack.pop()!;
      stack.push([op, stack.pop()!, b]);
    }
  }
  assert.equal(stack.length, 1, String(w));
  return stack[0];
}
function lighting(ops: Instruction[], entry: Scenario["entry"], visuals: Record<number, BnrRec[]>) {
  const levels = new Map<number, number | undefined>();
  for (const pc of Object.values(entry)) levels.set(pc, undefined);
  for (const [i, op] of ops.entries()) {
    if (!levels.has(i)) continue;
    let level = levels.get(i);
    for (const r of [...(visuals[i] ?? []), op.t === "effect" ? op.rec : undefined]) {
      if (r?.ev === "tod") level = Number(r.v);
      if (r?.layer === "bak" && Array.isArray(r.stems) && level != null)
        r.stems = [r.stems[0].slice(0, -1) + level];
    }
    if (op.t === "branch") {
      levels.set(op.to, level);
      if (!op.test) continue;
    }
    if (!["end", "return", "goto"].includes(op.t)) levels.set(i + 1, level);
  }
}
export function compile(
  scene: string,
  native: ReturnType<typeof lscr>,
  text: string[],
  voices: Record<string, string>,
) {
  const { labels, statements } = native;
  const ops: Instruction[] = [],
    entry: Scenario["entry"] = {},
    visuals: Record<number, BnrRec[]> = {},
    audioBefore: Record<number, BnrRec[]> = {};
  const pages: NonNullable<Scenario["pages"]> = {},
    interludes: Record<number, Interlude> = {},
    demoDelays: Record<number, number> = {},
    deadlines: Record<number, number> = {};
  const inserted: number[] = [],
    skipBranches: number[] = [],
    demoLines: number[] = [];
  // Native labels use byte PCs. Save slots use indices in the projected story stream.
  const offsets: Record<number, number> = {},
    ends: Record<number, number> = {},
    locals: Record<number, number> = {};
  const layers = new Layers();
  let options: Option[] = [],
    prior: number[] = [],
    novel = false,
    demoDelay = 0,
    demo = false,
    replay = false,
    tod = 0;
  const visual = (r: BnrRec, i = ops.length) => (visuals[i] ??= []).push(r);
  const start = scene === "1012_030_2" ? labels[10] : labels[0];
  if (!/^[1235]/.test(scene)) return { entry: { 0: 0 }, ops: [{ t: "end" }] };
  let pc = start;
  offsets[start] = 0;
  for (const statement of statements) {
    let { offset, words: w } = statement;
    if (offset < start) continue;
    pc = offset + 4 * (w.length + 2);
    offsets[offset] = ops.length;
    while (w[0] === 0 && (w[1] === 4 || w[1] === 3)) {
      const end = ends[offset];
      ops.push({ t: "branch", to: end });
      offset += 8;
      offsets[offset] = ops.length;
      w = w[1] === 3 ? [0, 2, w[2], end, ...w.slice(3)] : w.slice(2);
    }
    if (!w.length) continue;
    if (w.at(-2) === 4 && w.at(-1) === 136) {
      demo = !!w[2];
      demoDelay = w[5] ?? 0;
      continue;
    }
    const old = w;
    if (w[0] === 0 && w[1] === 12 && w[2] < offset && w.length > 3) {
      w = w.slice(3);
      offsets[offset + 12] = ops.length;
    }
    if (
      w[0] === 2 &&
      w[5] === 6 &&
      w[6] === 27 &&
      w.at(-2) === 6 &&
      [0, 1, 2, 3, 4, 5, 6, 7, 25, 26].includes(w.at(-1)!)
    ) {
      const rhs = w.slice(7, -2);
      if (!tokens(rhs).some((t) => t.tag === 4 || t.tag === 0 || t.tag === 1))
        locals[w[1]] = numbers(w, locals)[0];
    }
    const calls = tokens(w).filter((t) => t.tag === 4);
    if (calls.some((t) => t.arg === 195)) {
      visual({ ev: "clock" });
      continue;
    }
    const timer = calls.find((t) => t.arg === 196);
    if (timer) {
      const voice = calls.find((t) => t.arg === 138 && t.at < timer.at),
        from = voice ? voice.at + 2 : 0;
      const ms = Math.trunc(numbers(w.slice(from, timer.at), locals)[0]);
      assert(ms >= 0 && ms < 600000, scene + " " + w);
      visual({ ev: "sync", ms }, ops.length + Number(!!voice));
      w = [...w.slice(0, from), ...w.slice(timer.at + 2)];
      if (w.at(-2) === 6 && w.at(-1) === 21) w = w.slice(0, -2);
      if (!w.length) continue;
    }
    const layer = layers.read(w, text);
    if (layer) visual(layer);
    const fn = w.at(-2) === 4 ? w.at(-1)! : -1;
    if (fn === 153 && w.length > 14 && w[4] === 26) continue;
    if (old !== w && !(old.at(-2) === 4 && old.at(-1) === 144) && [130, 131, 133, 144].includes(fn))
      inserted.push(ops.length);
    const [tag, arg, x, y] = w;
    if (tag === 0) {
      if (arg === 7 || arg === 8) replay = true;
      if (arg === 10) replay = false;
      if (arg === 2) {
        if (x) ends[x] = y;
        if (w[4] === 4 && w[5] === 238) skipBranches.push(ops.length);
        const test = w[4] === 4 || (w[4] === 2 && w[5] !== 0) ? 0 : expression(w.slice(4, -2));
        ops.push({ t: "branch", test, to: x ? x + 8 : y });
      }
      if (arg === 12 && !replay && x > offset) ops.push({ t: "branch", to: x });
      if (arg === 1) {
        ops.push({ t: "return" });
        offsets[offset + 16] = ops.length;
      }
    } else if (tag === 1 && arg >= 5 && arg <= 28)
      ops.push({ t: "set", key: arg, add: !!w.at(-1), value: expression(w.slice(2, -2)) });
    else if (fn === 199) ops.push({ t: "flag", key: expression(w.slice(0, -5)), value: w.at(-3)! });
    else if (fn === 208) options.push({ token: arg, flag: w[4], lock: expression(w.slice(5, -5)) });
    else if (tag === 2 && !arg && w[10] === 4 && w[11] === 209) {
      ops.push({ t: "choice", options });
      options = [];
    } else if (tag === 2 && !arg && w.length === 12 && w[9] === 1 && w[11] === 2)
      ops.push({ t: "decrement" });
    else if (tag === 3) {
      assert(arg < text.length);
      if ([130, 131, 133].includes(fn)) {
        if (w.at(-3)) prior = [];
        if (novel || prior.length) pages[ops.length] = { novel, before: [...prior] };
        prior.push(arg);
        if (demo) {
          demoLines.push(ops.length);
          if (demoDelay) demoDelays[ops.length] = demoDelay;
        }
        ops.push({ t: "line", token: arg });
      } else if (fn === 144 || fn === 172)
        ops.push({ t: fn === 144 ? "speaker" : "filter", token: arg });
      else if (fn === 193) ops.push({ t: "movie", id: Number(text[arg].slice(2)) });
      else if (fn === 0 || fn === 1) {
        const dest = text[arg].toLowerCase();
        if (/^catch[23]?$/.test(dest))
          interludes[ops.length] = { script: dest, label: w[4] } as Interlude;
        else ops.push({ t: fn ? "call" : "goto", scene: dest, label: w[4] });
      }
    } else if (fn === 144) ops.push({ t: "speaker", token: 0 });
    else if (fn === 5 || fn === 197) ops.push({ t: fn === 5 ? "return" : "end" });
    else {
      for (const call of tokens(w).filter((t) => t.tag === 4)) {
        const id = call.arg;
        const rec = effect(id, w.slice(0, call.at), tod, id === 148 ? { ...locals, 0: 0 } : locals);
        if (!rec) continue;
        if ([141, 167, 168, 235].includes(id)) {
          if (visuals[ops.length]) rec.afterVisual = visuals[ops.length].length;
          (audioBefore[ops.length] ??= []).push(rec);
          continue;
        }
        if (isVisual(id, rec)) {
          visual(rec);
          continue;
        }
        if (rec.ev === "voice") {
          const group = Number(rec.group) < 0 ? scene.slice(0, 4) : rec.group;
          const name =
            [group, rec.id, rec.chr]
              .map((v, i) => String(v).padStart(i === 2 ? 2 : 4, "0"))
              .join("_") + ".OGG";
          assert(voices[name], scene + " " + name + " " + w);
          rec.clip = voices[name];
        }
        if (rec.ev === "tod") tod = Number(rec.v);
        if (rec.ev === "novel" && !rec.ero) {
          novel = !!rec.flag;
          prior = [];
        }
        ops.push({ t: "effect", rec });
      }
    }
  }
  assert(!options.length);
  offsets[pc] = ops.length;
  for (const op of ops)
    if (op.t === "branch") {
      assert(op.to in offsets, scene + " " + op.to);
      op.to = offsets[op.to];
    }
  for (const [k, v] of Object.entries(labels)) if (v in offsets) entry[+k] = offsets[v];
  lighting(ops, entry, visuals);
  for (const i of demoLines) {
    // A WR yields to the VM. A subsequent timer belongs to the closed
    // window, never to the preceding caption (2001, statement 0x15A8).
    const cue = visuals[i + 1]?.[0];
    if (cue?.ev === "sync") deadlines[i] = Number(cue.ms);
  }
  return {
    entry,
    ops,
    ...Object.fromEntries(
      Object.entries({
        visuals,
        pages,
        interludes,
        audioBefore,
        inserted,
        skipBranches,
        demoLines,
        demoDelays,
        deadlines,
      }).filter(([, v]) => Object.keys(v).length),
    ),
  };
}
