import { Operands, flagValue, type LscrGlobal } from "./lscr.ts";
import { readLscrWord } from "./native.ts";

interface Block {
  code: number;
  end: number;
  next: number;
  repeat: number;
  condition: number;
  cases: [number, number][];
}
export interface ScriptImage {
  bytes: DataView;
  labels: Record<number, number>;
  strings: string[];
}
interface Environment {
  globals: LscrGlobal[];
  flags: Map<number, number>;
  load(name: string): ScriptImage;
  timer: number;
  interrupt?: boolean;
  skip?: boolean;
  busy?: (voice: boolean, channel: number) => boolean;
}

/** Raw LSCR interpreter for numeric scripts and control flow. Byte offsets
 * are independent of the extracted scenario's save-compatible op indices. */
export class LscrVm {
  operands = new Operands();
  blocks: Block[] = [];
  pc = 0;
  status = 2;
  child?: LscrVm;
  parent?: LscrVm;
  waiting?: { id: number; args: number[]; deadline: number };
  polls = 0;
  image: ScriptImage;
  env: Environment;
  constructor(image: ScriptImage, env: Environment) {
    this.image = image;
    this.env = env;
    this.operands.strings = image.strings;
    this.operands.globals = env.globals;
  }
  enter(label: number) {
    const pc = this.image.labels[label];
    if (pc === undefined) return false;
    this.pc = pc;
    this.status = 2;
    this.blocks = [];
    this.waiting = undefined;
    this.operands = new Operands();
    this.operands.globals = this.env.globals;
    this.operands.strings = this.image.strings;
    return true;
  }
  private root(): LscrVm {
    return this.parent?.root() ?? this;
  }
  private read() {
    const { value, pc } = readLscrWord(this.image.bytes, this.pc);
    this.pc = pc;
    return value | 0;
  }
  private control(code: number) {
    if (code === 1) {
      this.status = 1;
      return true;
    }
    let b = this.blocks.at(-1);
    if (code === 2 || code === 5 || code === 6 || code === 7) {
      if (this.blocks.length >= 15) throw Error("LSCR block overflow");
      b = { code, end: 0, next: 0, repeat: 0, condition: 0, cases: [] };
      this.blocks.push(b);
      if (code === 2) b.next = this.read();
      if (code === 7) {
        const count = this.read();
        for (let i = 0; i < count; i++) b.cases.push([this.read(), this.read()]);
      }
      b.end = this.read();
      if (code === 5) {
        b.next = this.read();
        this.read();
        b.repeat = this.read();
      }
    } else if (code === 12) this.pc = this.read();
    else if (code === 10 || code === 11) {
      while (b && !(b.code === 5 || b.code === 6 || (code === 10 && b.code === 7))) {
        this.blocks.pop();
        b = this.blocks.at(-1);
      }
      if (b) this.pc = code === 10 ? b.end : b.code === 5 ? b.repeat : b.next;
    } else if (b) {
      if (code === 3) {
        if (b.condition) this.pc = b.end;
        else {
          b.code = 3;
          b.next = this.read();
        }
      } else if (code === 4 && b.condition) this.pc = b.end;
      else if (code >= 13 && code <= 16) {
        const value = Math.trunc(Number(this.operands.pop().value));
        b.condition = value;
        if (code === 13 && !value) this.pc = b.next || b.end;
        if (code === 14) this.pc = value ? b.repeat : b.end;
        if (code === 15 && !value) this.pc = b.end;
        if (code === 16) {
          const match =
            b.cases.find(([, v]) => v === value) ?? b.cases.find(([, v]) => v === -2147483648);
          this.pc = match?.[0] ?? b.end;
        }
      }
    }
    return false;
  }
  private command(now: number) {
    const prior = this.waiting;
    const id = prior?.id ?? this.read();
    // The implemented commands all declare signed integer numeric arguments.
    const pop = () => Math.trunc(Number(this.operands.pop().value)) | 0;
    const done = (result = 0, yielded = false) => {
      this.waiting = undefined;
      this.polls = 0;
      this.operands.push(5, result, 3);
      return yielded;
    };
    if (id <= 2) {
      const label = pop(),
        name = id === 2 ? undefined : String(this.operands.pop().value);
      const image = name === undefined ? this.image : this.env.load(name);
      if (id === 0) {
        const root = this.root();
        root.child = undefined;
        root.image = image;
        root.enter(label);
        return true;
      }
      this.child = new LscrVm(image, this.env);
      this.child.parent = this;
      this.child.enter(label);
      return done(0, true);
    }
    if (id === 5) return done();
    if (id === 198) return done(this.env.flags.get(pop()) ?? 0);
    if (id === 199) {
      const value = pop(),
        key = pop();
      this.env.flags.set(key, flagValue(key, value));
      return done();
    }
    if (id === 140 || id === 143 || id === 168) {
      const args = prior?.args ?? [pop(), pop()].reverse();
      const voice = id === 140;
      if (
        id === 143 ||
        !this.env.busy?.(voice, args[0]) ||
        (this.env.skip && (voice ? !!args[1] : !args[1]))
      )
        return done(0, true);
      this.waiting = { id, args, deadline: 0 };
      return true;
    }
    if (id === 195) {
      this.env.timer = now;
      return done();
    }
    if (id !== 194 && id !== 196 && id !== 236) throw Error("Unsupported native command " + id);
    const args =
      prior?.args ?? Array.from({ length: id === 196 ? 1 : id === 194 ? 3 : 4 }, pop).reverse();
    const deadline = prior?.deadline ?? ((id === 196 ? this.env.timer : now) + args[0]) >>> 0;
    const interrupted =
      !args[2] && (this.env.skip || (this.env.interrupt && (id === 196 || args[3] === 1)));
    if (id !== 196) this.polls++;
    const reached =
      id === 196
        ? now >>> 0 >= deadline
        : !!prior && (args[1] ? now >>> 0 >= deadline : this.polls >= args[0]);
    if (interrupted || reached) return done(0, true);
    this.waiting = { id, args, deadline };
    return true;
  }
  step(now = 0) {
    const tag = this.waiting ? 4 : this.read();
    let yielded = false;
    if (tag === 0) yielded = this.control(this.read());
    else if (tag >= 1 && tag <= 3) this.operands.push(tag, this.read());
    else if (tag === 4) yielded = this.command(now);
    else if (tag === 5) {
      const kind = this.read();
      const value =
        kind === 4
          ? this.image.bytes.getFloat32(this.pc, true)
          : this.image.bytes.getInt32(this.pc, true);
      this.pc += 4;
      this.operands.push(tag, value, kind);
    } else if (tag === 6) this.operands.operator(this.read());
    else throw Error("Invalid LSCR tag " + tag);
    while (this.blocks.at(-1)?.end === this.pc) this.blocks.pop();
    return yielded;
  }
  update(now: number) {
    if (!this.child && this.status === 2) {
      for (let budget = 100000; !this.step(now);) {
        if (--budget === 0) throw Error("LSCR update limit");
      }
    }
    if (this.child) {
      this.child.update(now);
      if (this.child?.status === 1) this.child = undefined;
    }
  }
}
