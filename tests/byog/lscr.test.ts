import { test, expect } from "vite-plus/test";
import { evaluate, newRoute } from "../../src/engine/core/flow";
import { LscrVm } from "../../src/engine/core/lscrVm";
import { numbers } from "../../tools/byog/effects";

const int = (v: number) => [5, 3, v];
const discard = [6, 30];
function machine(words: number[]) {
  const b = new DataView(new ArrayBuffer(words.length * 4));
  words.forEach((v, i) => b.setInt32(4 * i, v, true));
  const image = { bytes: b, labels: { 7: 128 }, strings: ["ab", "cd"] };
  return new LscrVm(image, {
    flags: new Map(),
    globals: [{ type: 3, value: 0 }],
    timer: 0,
    load: () => image,
  });
}

test("route expressions and folded operands use signed x86 arithmetic", () => {
  const route = newRoute();
  expect(evaluate(["div", -7, 3], route)).toBe(-2);
  expect(evaluate(["mod", -7, 3], route)).toBe(-1);
  expect(evaluate(["mul", 2147483647, 2147483647], route)).toBe(1);
  expect(evaluate(["add", 2147483647, 1], route)).toBe(-2147483648);
  expect(evaluate(["neg", -2147483648], route)).toBe(-2147483648);
  expect(evaluate(["not", ["and", 2, 4]], route)).toBe(0);
  expect(evaluate(["bitAnd", 2, 4], route)).toBe(0);
  expect(evaluate(["bitOr", 2, 4], route)).toBe(6);
  expect(() => evaluate(["div", -2147483648, -1], route)).toThrow(RangeError);
  expect(() => evaluate(["mod", 1, 0], route)).toThrow(RangeError);
  // Keep the order of operations when computing a timer base.
  expect(numbers([...int(1160), ...int(60), 6, 19, ...int(1000), 6, 18])).toEqual([19000]);
  // A binary32 intermediate loses the unit before the subtraction.
  expect(numbers([5, 4, 0x4b800000, ...int(1), 6, 16, ...int(16777216), 6, 17])).toEqual([0]);
});

test("indexed locals retain lvalues and only the discard removes the assignment", () => {
  const vm = machine([2, 1, ...int(15), 6, 27, ...int(17), 6, 0, 6, 26, ...discard, 0, 1]);
  for (let i = 0; i < 6; i++) expect(vm.step()).toBe(false);
  expect(vm.operands.ints[31]).toBe(16);
  expect(vm.operands.stack).toEqual([{ tag: 2, kind: 15, value: 1 }]);
  expect(vm.pc).toBe(56);
  expect(vm.step()).toBe(false);
  expect(vm.operands.stack).toEqual([]);
  expect(vm.step()).toBe(true);
  expect(vm.status).toBe(1);
});

test("switch dispatch, break unwinding and shared game flags", () => {
  const vm = machine([
    0,
    7,
    2,
    60,
    2,
    52,
    -2147483648,
    60,
    ...int(3),
    0,
    16,
    0,
    10,
    ...int(7),
    ...int(-1),
    4,
    199,
    ...discard,
    ...int(99),
    ...int(1),
    4,
    199,
    ...discard,
    0,
    1,
  ]);
  vm.step();
  vm.step();
  vm.step();
  expect(vm.pc).toBe(52);
  expect(vm.blocks.length).toBe(1);
  vm.step();
  expect(vm.pc).toBe(60);
  expect(vm.blocks.length).toBe(0);
  vm.update(0);
  expect(vm.env.flags.get(7)).toBe(-1);
  expect(vm.env.flags.get(99)).toBe(0);
});

test("same-image call immediately polls the child, resumes one update after return", () => {
  const parent = [...int(7), 4, 2, ...discard, 0, 1];
  const vm = machine([
    ...parent,
    ...Array(32 - parent.length).fill(0),
    ...int(1),
    ...int(0),
    ...int(1),
    4,
    194,
    ...discard,
    0,
    1,
  ]);
  vm.update(0);
  expect(vm.child?.waiting?.id).toBe(194);
  expect(vm.pc).toBe(20);
  vm.update(20);
  expect(vm.child?.waiting).toBeUndefined();
  expect(vm.child?.pc).toBe(172);
  vm.update(40);
  expect(vm.child).toBeUndefined();
  expect(vm.pc).toBe(20);
  vm.update(60);
  expect(vm.status).toBe(1);
});

test("a timer leaves its PC fixed until the poll at the absolute deadline", () => {
  const vm = machine([4, 195, ...discard, ...int(60), 4, 196, ...discard, 0, 1]);
  vm.update(1000);
  expect(vm.pc).toBe(36);
  vm.update(1059);
  expect(vm.waiting?.deadline).toBe(1060);
  vm.update(1060);
  expect(vm.pc).toBe(36);
  expect(vm.waiting).toBeUndefined();
  expect(vm.operands.stack[0].value).toBe(0);
  vm.update(1080);
  expect(vm.status).toBe(1);
});
