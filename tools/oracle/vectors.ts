import assert from "node:assert/strict";
import { LscrVm } from "../../src/engine/core/lscrVm.ts";
import { lscr, tokens } from "../byog/native.ts";

const int = (x: number) => [5, 3, x];
const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0];
const float = (x: number) => [5, 4, bits(x)];
const discard = [6, 30],
  end = [0, 1];
const fields =
  "seq step pc depth tag kind value blocks status waiting global int0 int31 float0 flag7 flag99 child childPC childStatus polls yield".split(
    " ",
  );
const stringBits = (s: string) => Buffer.from(s + "\0\0\0\0", "latin1").readUInt32LE();

export function vectors(scripts: Record<string, Buffer>) {
  const chunks: Buffer[] = [],
    rows: { label: string; values: number[] }[] = [];
  const counts: Record<string, number> = {};
  function add(label: string, words: number[], steps: number, type = 3, whole = false, input = 0) {
    const seq = chunks.length;
    const data = Buffer.alloc(20 + words.length * 4);
    [words.length, steps, +whole, type, input, ...words].forEach((v, i) => data.writeInt32LE(v | 0, i * 4));
    chunks.push(data);
    const image = {
      bytes: new DataView(data.buffer, data.byteOffset + 20, words.length * 4),
      labels: { 7: 128 },
      strings: ["ab", "cd"],
    };
    const flags = new Map<number, number>();
    const vm = new LscrVm(image, {
      globals: [{ type, value: 0 }],
      flags,
      load: () => image,
      timer: 0,
      skip: !!(input & 1),
      interrupt: !!(input & 2),
      busy: () => busy,
    });
    let busy = false;
    for (let i = 0; i < steps; i++) {
      busy = i < 2;
      const now = 1000 + 20 * i;
      let yielded;
      try {
        yielded = whole ? vm.update(now) : vm.step(now);
      } catch (error) {
        if (!(error instanceof RangeError && error.message === "LSCR integer divide fault")) throw error;
        rows.push({ label, values: [seq, i, vm.pc, 0xffffffff] });
        counts.fault = (counts.fault ?? 0) + 1;
        break;
      }
      const { stack, globals, ints, floats } = vm.operands;
      const top = stack.at(-1),
        value = top?.value ?? 0,
        g = Number(globals[0].value);
      const values = [
        seq,
        i,
        vm.pc,
        stack.length,
        top?.tag ?? 0,
        top?.kind ?? 0,
        typeof value === "string"
          ? stringBits(value)
          : top?.kind === 4 && top.tag === 5
            ? bits(value)
            : value,
        vm.blocks.length,
        vm.status,
        +!!vm.waiting,
        type === 5
          ? stringBits(String(globals[0].value || ""))
          : type === 4
            ? bits(g)
            : type === 2
              ? g & 65535
              : g,
        ints[0] ?? 0,
        ints[31] ?? 0,
        bits(floats[0] ?? 0),
        flags.get(7) ?? 0,
        flags.get(99) ?? 0,
        +!!vm.child,
        vm.child?.pc ?? 0,
        vm.child?.status ?? 0,
        vm.child?.polls ?? vm.polls,
        +!!yielded,
      ];
      if (vm.child)
        values.push(+!!vm.child.waiting, vm.child.operands.stack.length, vm.child.operands.ints[0] ?? 0);
      for (const cell of stack.slice(0, -1)) {
        const { tag, kind, value: v } = cell;
        values.push(tag, kind, typeof v === "string" ? stringBits(v) : tag === 5 && kind === 4 ? bits(v) : v);
      }
      rows.push({ label, values: values.map((n) => n >>> 0) });
      const group = label.split(" ")[0];
      counts[group] = (counts[group] ?? 0) + 1;
    }
  }
  const edges = [-2147483648, -1500, -7, -1, 0, 1, 2, 7, 1500, 2147483647];
  for (let op = 8; op <= 22; op++)
    for (const a of edges)
      for (const b of edges) {
        if ([19, 20].includes(op) && (!b || (a === -2147483648 && b === -1)))
          add(`compound ${a} op${op - 15} ${b}`, [1, 0, ...int(a), 6, 0, ...int(b), 6, op - 15], 5);
        add(`int ${a} op${op} ${b}`, [...int(a), ...int(b), 6, op, ...discard], 4);
      }
  for (const a of edges)
    for (const op of [23, 24, 28, 29, 30]) add(`unary ${op} ${a}`, [...int(a), 6, op], 2);
  for (const type of [1, 2, 3, 4])
    for (const op of [0, 1, 2, 3, 4, 5, 6, 7, 25, 26]) {
      for (const a of [-32769, -7, 0, 65535, 2147483647]) {
        const operand = op < 8 ? int(3) : [];
        add(
          `global ${type} ${a} op${op}`,
          [1, 0, ...int(a), 6, 0, ...operand, 6, op, ...int(0), 6, 16, ...discard],
          op < 8 ? 8 : 7,
          type,
        );
      }
    }
  for (const [id, index] of [
    [0, 0],
    [1, 15],
    [26, 0],
  ])
    for (const op of [0, 1, 2, 3, 4, 25, 26]) {
      add(
        `local ${id} op${op}`,
        [
          2,
          id,
          ...int(index),
          6,
          27,
          ...float(-7.5),
          6,
          0,
          ...(op < 8 ? int(2) : []),
          6,
          op,
          ...int(0),
          6,
          16,
          ...discard,
        ],
        op < 8 ? 10 : 9,
      );
    }
  for (let op = 8; op <= 24; op++)
    for (const a of [-1.25, 0, 0.5])
      for (const b of [int(1), float(-2.5)]) {
        add(
          `float ${a} op${op} ${b}`,
          [...float(a), ...(op < 23 ? b : []), 6, op, ...discard],
          op < 23 ? 4 : 3,
        );
      }
  for (const op of [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22])
    for (const a of [0, 1])
      for (const b of [0, 1]) add(`string ${a} op${op} ${b}`, [3, a, 3, b, 6, op, ...discard], 4);
  add("string assign", [1, 0, 3, 0, 6, 0, 3, 1, 6, 16, ...discard], 6, 5);
  for (const type of [1, 2, 3, 4])
    for (const x of [-1.5, 0.25, 7.95, 32768.5])
      add("global float " + type + " " + x, [1, 0, ...float(x), 6, 0, ...int(0), 6, 16], 5, type);
  add("stack discard empty", [6, 30], 1);
  add("stack multi", [...int(1), ...int(-3), ...int(2), 6, 18, 6, 16, ...discard], 6);
  for (const key of [7, 99])
    for (const value of [-1, 0, 1, 17])
      add(
        `flag ${key} ${value}`,
        [...int(key), ...int(value), 4, 199, ...discard, ...int(key), 4, 198, ...discard],
        7,
      );
  for (const n of [0, 1]) {
    add("if else " + n, [0, 2, 36, 128, ...int(n), 0, 13, 0, 4], 4);
    add("if elseif " + n, [0, 2, 36, 128, ...int(n), 0, 13, 0, 3, 100], 4);
  }
  add("jump direct", [0, 12, 128], 1);
  for (const n of [-1, 0, 1]) {
    for (const next of [0, 100]) add(`if ${n} ${next}`, [0, 2, next, 128, ...int(n), 0, 13], 3);
    add(`for ${n}`, [0, 5, 128, 100, 0, 112, ...int(n), 0, 14], 3);
    add(`while ${n}`, [0, 6, 128, ...int(n), 0, 15], 3);
    for (const def of [[], [108, -2147483648]])
      add(
        `switch ${n} ${def}`,
        [0, 7, 2 + def.length / 2, 100, -1, 104, 1, ...def, 128, ...int(n), 0, 16],
        3,
      );
  }
  for (const op of [10, 11]) {
    add(`jump for ${op}`, [0, 5, 128, 100, 0, 112, 0, 2, 0, 96, 0, op], 3);
    add(`jump while ${op}`, [0, 6, 128, 0, op], 2);
  }
  add("jump nested", [0, 6, 128, 0, 2, 0, 128, 0, 12, 128], 3);
  for (const id of [194, 236])
    for (const [n, ms] of [
      [0, 0],
      [1, 0],
      [3, 0],
      [60, 1],
    ]) {
      add(
        `wait ${id} ${n}`,
        [...int(n), ...int(ms), ...int(1), ...(id === 236 ? int(0) : []), 4, id, ...discard, ...end],
        ms ? 5 : Math.max(n, 2) + 1,
        3,
        true,
      );
    }
  add("wait timer", [4, 195, ...discard, ...int(60), 4, 196, ...discard, ...end], 5, 3, true);
  for (const id of [140, 143, 168])
    for (const arg of [0, 1]) {
      add(
        "media " + id + " " + arg,
        [...int(0), ...int(arg), 4, id, ...discard, ...end],
        id === 143 ? 2 : 4,
        3,
        true,
      );
    }
  for (const id of [194, 236])
    for (const hold of [0, 1])
      for (const input of [1, 2]) {
        add(
          "input " + id + " " + hold + " " + input,
          [...int(3), ...int(0), ...int(hold), ...(id === 236 ? int(1) : []), 4, id, ...discard, ...end],
          4,
          3,
          true,
          input,
        );
      }
  for (const id of [140, 168])
    for (const arg of [0, 1])
      for (const input of [1, 2])
        add(
          `media ${id} arg=${arg} input=${input}`,
          [...int(0), ...int(arg), 4, id, ...discard, ...end],
          4,
          3,
          true,
          input,
        );
  for (const id of [0, 1, 2]) {
    const code = [...(id === 2 ? [] : [3, 0]), ...int(7), 4, id, ...discard, ...end];
    add(
      "call " + id,
      [
        ...code,
        ...Array(32 - code.length).fill(0),
        ...int(3),
        ...int(0),
        ...int(1),
        4,
        194,
        ...discard,
        ...end,
      ],
      5,
      3,
      true,
    );
  }
  // Preserve native operand order, including local assignments feeding
  // 3012's absolute timers. Relocate only straight-line token spans.
  for (const [scene, bnr] of Object.entries(scripts)) {
    const stores: number[] = [];
    for (const { offset, words } of lscr(bnr).statements) {
      const list = tokens(words);
      if (
        scene === "3012" &&
        offset >= 0x1784c &&
        offset <= 0x181fc &&
        words[0] === 2 &&
        words[1] === 0 &&
        words.at(-2) === 6
      )
        stores.push(...words, ...discard);
      for (const t of list)
        if (t.tag === 4 && t.arg === 196) {
          const prior = list.filter((p) => p.tag === 4 && p.at < t.at).at(-1);
          const prefix = words.slice(prior ? prior.at + 2 : 0, t.at);
          if (!tokens(prefix).every((p) => [2, 5, 6].includes(p.tag))) continue;
          const code = [...stores, ...prefix, 4, 196];
          add(scene + " timer " + offset.toString(16), code, tokens(code).length);
        }
      if (scene === "2001" && offset === 0x1580) add(scene + " WR", words, list.length);

      let start = 0,
        depth = 0,
        steps = 0;
      for (const t of tokens(words)) {
        if (t.tag === 5 && (t.arg === 3 || t.arg === 4)) {
          if (!depth) start = t.at;
          depth++;
          steps++;
        } else if (t.tag === 6 && t.arg >= 8 && t.arg <= 24 && depth >= (t.arg >= 23 ? 1 : 2)) {
          if (t.arg < 23) depth--;
          steps++;
          add(scene + " " + (offset + start * 4).toString(16), words.slice(start, t.at + 2), steps);
        } else depth = steps = 0;
      }
    }
  }
  // The parent retains its local while the child writes the shared global.
  const local = [2, 0, ...int(0), 6, 27];
  const parent = [...local, ...int(9), 6, 0, ...discard, ...int(7), 4, 2, ...discard, ...end];
  add(
    "call shared",
    [
      ...parent,
      ...Array(32 - parent.length).fill(0),
      ...local,
      ...int(-1),
      6,
      0,
      ...discard,
      1,
      0,
      ...int(17),
      6,
      0,
      ...discard,
      ...int(2),
      ...int(0),
      ...int(1),
      4,
      194,
      ...discard,
      ...end,
    ],
    4,
    3,
    true,
  );
  add("wait float", [...float(2.75), ...int(0), ...int(1), 4, 194, ...discard, ...end], 3, 3, true);
  add("stack limit", Array.from({ length: 256 }, () => [1, 0]).flat(), 256);
  add("jump end", end, 1);
  add("jump markers", [0, 0, 0, 8, 0, 9], 3);
  add("jump switch break", [0, 7, 1, 24, 1, 96, 0, 10], 2);
  add("jump backward", [...int(1), 0, 12, 0], 6);
  add("call ret", [4, 5, ...discard, ...end], 3);
  add("wait step", [...int(3), ...int(0), ...int(1), 4, 194, ...discard, ...end], 8);
  add("wait expired", [4, 195, ...discard, ...int(0), 4, 196, ...discard, ...end], 6);
  let index = 0;
  return {
    data: Buffer.concat(chunks),
    counts,
    verify(actual: number[]) {
      const { label, values } = rows[index++];
      assert.equal(actual.length, values.length, label);
      for (let j = 0; j < values.length; j++)
        assert.equal(
          actual[j],
          values[j],
          label +
            " #" +
            actual.slice(0, 2) +
            " " +
            (fields[j] ?? "extra[" + j + "]") +
            " native " +
            actual[j] +
            " TS " +
            values[j],
        );
    },
    finish() {
      assert.equal(index, rows.length);
      return { programs: chunks.length, states: index };
    },
  };
}
