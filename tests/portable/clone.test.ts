import { expect, test } from "vite-plus/test";
import { cameraSnapshot } from "../../src/engine/core/camera";
import { restoreCast, type SpriteStyle } from "../../src/engine/core/cast";
import { clone } from "../../src/engine/core/clone";
import { loadScene, session } from "../helpers/headlessHarness";

test("snapshot data preserves holes, aliases, cycles and own data properties", () => {
  const shared = { value: Infinity, absent: undefined };
  const row = [shared, undefined, shared, undefined, NaN, -0];
  delete row[1];
  const source = { row, ["__proto__"]: shared, links: [] as unknown[] };
  source.links.push(source);
  const result = clone(source);
  expect(result).toStrictEqual(structuredClone(source));
  expect(1 in result.row).toBe(false);
  expect(result.row[0]).toBe(result.row[2]);
  expect(result.links[0]).toBe(result);
  expect(result.__proto__).toBe(result.row[0]);
  expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
  result.__proto__.value = 1;
  expect(shared.value).toBe(Infinity);
  for (const invalid of [new Map(), new Uint8Array(2), () => 0])
    expect(() => clone(invalid)).toThrow(TypeError);
});

test("paused camera and restored cast detach nested state", () => {
  const camera = { x: 2, y: 3, zoom: 1, paused: true, pan: { x: 7, y: 8, frames: 60 } };
  const saved = { sprites: { a: "actor" }, spriteStyle: { a: { slot: 2, alpha: 128 } } };
  const cast = { sprites: {}, positions: {}, spriteStyle: {} as SpriteStyle };
  const snapshot = cameraSnapshot(camera, Infinity);
  restoreCast(cast, loadScene("1002").program, 16, saved);
  expect(snapshot).toStrictEqual(structuredClone(camera));
  expect(cast.spriteStyle).toStrictEqual(structuredClone(saved.spriteStyle));
  expect(snapshot.pan).not.toBe(camera.pan);
  expect(cast.spriteStyle.a).not.toBe(saved.spriteStyle.a);
});

test("real session snapshot and save match structuredClone and stay detached", async () => {
  const game = session();
  game.dispatch({ type: "reducedMotion", enabled: true });
  await game.start("1002");
  game.dispatch({ type: "advance" });
  const snapshot = game.getSnapshot();
  const save = game.captureSave()!;
  expect(save.scene).toBe("1002");
  expect(clone(snapshot)).toStrictEqual(structuredClone(snapshot));
  expect(clone(save)).toStrictEqual(structuredClone(save));
  expect(snapshot.route).not.toBe(game.runner!.route);
  expect(save.route!.g).not.toBe(game.runner!.route.g);
  expect(save.sound!.voice0).not.toBe(game.sound.voice0);
});
