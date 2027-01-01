import { controlsPresenter } from "../../src/engine/vm/controls";
import { test, expect } from "vite-plus/test";
import { padSampler, gridMove, routeInput } from "../../src/engine";
import { acceptRepeat, routePad, routeDirection, routeContext } from "../../src/engine/input/routeInput";
import { wheelGesture, touchRelease } from "../../src/engine/input/gesturesCore";
import { defaultInputs } from "../../src/engine/core/inputPrefs";
import { session } from "../helpers/headlessHarness";

test("held stick waits for neutral, repeats after 450/100 and retains a disabled grid column", () => {
  expect(acceptRepeat(true, 2, 1)).toBe(false);
  expect(acceptRepeat(true, 2, 2)).toBe(true);
  const sample = padSampler();
  const move = (axis: number, now: number) =>
    sample({ connected: true, mapping: "standard", axes: [0, axis], buttons: [] }, now);
  expect(move(1, 0)).toBeUndefined();
  move(0, 1);
  expect(move(0.63, 2)?.command).toBe("down");
  expect(move(0.4, 451)).toBeUndefined();
  expect(move(0.4, 452)?.repeat).toBe(true);
  expect(move(0.4, 551)).toBeUndefined();
  expect(move(0.4, 552)?.repeat).toBe(true);
  const tile = (left: number, top: number, disabled = false) => ({
    left,
    top,
    width: 10,
    height: 10,
    disabled,
  });
  const tiles = [tile(10, 0), tile(0, 10), tile(10, 10, true), tile(0, 20), tile(10, 20)];
  expect(gridMove(tiles, tiles[0], "down")).toBe(tiles[1]);
  expect(gridMove(tiles, tiles[1], "down", 15)).toBe(tiles[4]);
});
test.each([
  { count: 2, direction: "up", index: 0 },
  { count: 2, direction: "down", index: 1 },
  { count: 1, direction: "up", index: 0 },
  { count: 1, direction: "down", index: 0 },
] as const)(
  "pad requires navigation on each prompt ($count rows, $direction)",
  ({ count, direction, index }) => {
    const reader = session();
    const pad = {};
    const press = (command: "up" | "down" | "left" | "confirm") => routePad(reader, command, 0, false, pad);
    expect(press("confirm")).toEqual({ type: "advance" });
    reader.choices = [
      { text: "first", value: 3 },
      { text: "second", value: 5 },
    ].slice(0, count);
    for (let prompt = 0; prompt < 2; prompt++) {
      reader.choices = [...reader.choices];
      reader.selected = 0;
      expect(press("left")).toBeUndefined();
      for (let i = 0; i < 20; i++) expect(press("confirm")).toBeUndefined();
      expect(press(direction)).toEqual({ type: "highlight", index, focus: true });
      reader.selected = index;
      expect(press("confirm")).toEqual({ type: "choose", value: reader.choices[index].value });
    }
  },
);

test("only confirm chooses a script value and repeat or long contacts cannot advance", () => {
  const reader = session();
  reader.choices = [{ text: "answer", value: 3 }];
  expect(routePad(reader, "confirm", 1, false)).toBeUndefined();
  expect(routeDirection(reader, "down")).toBeUndefined();
  expect(routeContext(reader, "hide")).toEqual({ type: "openPanel", panel: "menu" });
  expect(
    routeInput(reader, defaultInputs.keys, {
      key: "PageDown",
      button: false,
      overlay: false,
      blockEscape: false,
    }),
  ).toBe("consume");
  const wheel = wheelGesture();
  expect(wheel(0, 48, false)).toEqual({ type: "advance" });
  expect(wheel(100, 50, false)).toBeUndefined();
  expect(touchRelease(true, false, 600, false, false, false)).toBe("cancel");
});
test("a passive connection leaves touch active and disconnect restores it", () => {
  const controls = controlsPresenter(true);
  controls.send({ type: "connected", active: true });
  expect(controls.read(defaultInputs).device).toBe("touch");
  controls.send({ type: "device", device: "gamepad" });
  expect(controls.read(defaultInputs).device).toBe("gamepad");
  controls.send({ type: "connected", active: false });
  expect(controls.read(defaultInputs).device).toBe("touch");
});
test("Space advances text but cannot confirm a story choice, including focused buttons", () => {
  const reader = session();
  const press = (key: string, button = false, overlay = false) =>
    routeInput(reader, defaultInputs.keys, { key, button, overlay, blockEscape: false });
  expect(press(" ")).toEqual({ type: "advance" });
  reader.choices = [{ text: "answer", value: 3 }];
  expect(press(" ")).toBe("consume");
  expect(press(" ", true)).toBe("consume");
  expect(press(" ", true, true)).toBeUndefined();
  expect(press("Enter")).toEqual({ type: "choose", value: 3 });
  expect(press("Enter", true)).toBeUndefined();
});
