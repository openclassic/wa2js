// LSCR tag 6, native dispatch at 451A60. The compound forms 1..7
// have the same arithmetic as 16..22 but write through the left operand.
export const binaryOps = [
  "eq",
  "lt",
  "gt",
  "le",
  "ge",
  "and",
  "or",
  "ne",
  "add",
  "sub",
  "mul",
  "div",
  "mod",
  "bitAnd",
  "bitOr",
] as const;
export type BinaryOp = (typeof binaryOps)[number];
export function integer(op: BinaryOp, a: number, b: number): number {
  a |= 0;
  b |= 0;
  switch (op) {
    case "eq":
      return +(a === b);
    case "lt":
      return +(a < b);
    case "gt":
      return +(a > b);
    case "le":
      return +(a <= b);
    case "ge":
      return +(a >= b);
    case "and":
      return +(!!a && !!b);
    case "or":
      return +(!!a || !!b);
    case "ne":
      return +(a !== b);
    case "add":
      return (a + b) | 0;
    case "sub":
      return (a - b) | 0;
    case "mul":
      return Math.imul(a, b);
    case "div":
    case "mod":
      if (!b || (a === -2147483648 && b === -1)) throw new RangeError("LSCR integer divide fault");
      return (op === "div" ? a / b : a % b) | 0;
    case "bitAnd":
      return a & b;
    case "bitOr":
      return a | b;
  }
}

export function numeric(code: number, a: number, b = 0, float = false) {
  if (code === 23) return float ? Math.fround(-a) : -a | 0;
  if (code === 24) return +!a;
  if (code === 25 || code === 26) return numeric(code === 25 ? 16 : 17, a, 1, float);
  if (!float) return integer(binaryOps[code - 8], a, b);
  a = Math.fround(a);
  b = Math.fround(b);
  switch (code) {
    case 9:
      return +(a < b);
    case 10:
      return +(a > b);
    case 13:
      return +(!!a && !!b);
    case 14:
      return +(!!a || !!b);
    case 16:
      return Math.fround(a + b);
    case 17:
      return Math.fround(a - b);
    case 18:
      return Math.fround(a * b);
    case 19:
      return Math.fround(a / b);
    default:
      throw Error("Unsupported LSCR float operator " + code);
  }
}
export function narrowGlobal(type: number, value: number) {
  switch (type) {
    case 1:
      return value & 255;
    case 2:
      return (value << 16) >> 16;
    case 3:
      return value | 0;
    case 4:
      return Math.fround(value);
    default:
      throw Error("Invalid numeric global type");
  }
}
export function localSlot(id: number, index: number) {
  return (id % 26) * 16 + index;
}
export function flagValue(key: number, value: number) {
  return key === 99 ? 0 : value | 0;
}

export type Cell = { tag: number; kind: number; value: number | string };
const literal = (value: number | string, kind = 3): Cell => ({ tag: 5, kind, value });
export type LscrGlobal = { type: number; value: number | string };
export class Operands {
  stack: Cell[] = [];
  globals: LscrGlobal[] = [];
  strings: string[] = [];
  ints: number[] = [];
  floats: number[] = [];
  push(tag: number, value: number, kind = -1) {
    if (this.stack.length === 255) return;
    this.stack.push({ tag, kind, value });
  }
  private resolve(cell: Cell) {
    const id = Number(cell.value);
    if (cell.tag === 1) {
      const g = this.globals[id];
      return literal(g.value, Math.max(3, g.type));
    }
    if (cell.tag === 2) {
      if (cell.kind < 0) return literal(0);
      const float = id >= 26;
      return literal(
        (float ? this.floats : this.ints)[localSlot(id, cell.kind)] ?? 0,
        float ? 4 : 3,
      );
    }
    if (cell.tag === 3) return literal(this.strings[id], 5);
    return cell;
  }
  pop() {
    return this.resolve(this.stack.pop() ?? literal(0));
  }
  private store(dest: Cell, value: number | string) {
    const id = Number(dest.value);
    if (dest.tag === 1) {
      const g = this.globals[id];
      g.value = g.type === 5 ? String(value) : narrowGlobal(g.type, Number(value));
    } else if (dest.tag === 2 && dest.kind >= 0) {
      const slot = localSlot(id, dest.kind);
      if (id >= 26) this.floats[slot] = Math.fround(Number(value));
      else this.ints[slot] = Number(value) | 0;
    }
  }
  operator(code: number) {
    if (code < 0 || code > 30) throw Error("Invalid LSCR operator " + code);
    if (code === 28 || code === 29) return;
    const operand = this.stack.at(-1);
    const rhs = this.pop();
    if (code === 30) return;
    const dest = this.stack.at(-1);
    if (code === 27) {
      if (dest && rhs.kind === 3) dest.kind = Number(rhs.value);
      return;
    }
    if (code === 0) {
      if (dest) this.store(dest, rhs.value);
      return;
    }
    const unary = code >= 23;
    const lhs = unary ? rhs : code < 8 && dest ? this.resolve(dest) : this.pop();
    const float = lhs.kind === 4 || rhs.kind === 4;
    const op = code < 8 ? code + 15 : code;
    if (lhs.kind === 5 || rhs.kind === 5) {
      const a = String(lhs.value),
        b = String(rhs.value);
      if (code < 8) this.stack.pop();
      else if (code === 16) this.stack.push(literal(a + b, 5));
      else if (code === 8) this.stack.push(literal(+(a === b)));
      else if (code === 15) this.stack.push(literal(b === a ? 0 : b < a ? -1 : 1));
      return;
    }
    // The native float jump tables route unsupported combinations to
    // diagnostics after consuming both operands, without pushing a result.
    if (float && ![9, 10, 13, 14, 16, 17, 18, 19, 23, 24, 25, 26].includes(op)) {
      if (code < 8) this.stack.pop();
      return;
    }
    const result = numeric(op, Number(lhs.value), Number(rhs.value), float);
    if (code < 8) {
      if (dest) this.store(dest, result);
    } else if (code === 25 || code === 26) {
      // Pop resolves the reference but the saved lvalue stays on the stack.
      const ref = operand;
      if (ref) {
        this.store(ref, result);
        this.stack.push(ref);
      }
    } else this.stack.push(literal(result, float && code >= 16 && code !== 24 ? 4 : 3));
  }
}
