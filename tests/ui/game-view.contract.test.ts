// @vitest-environment vue-client
import { test, expect, vi, afterEach } from "vite-plus/test";
import { h, nextTick } from "vue";
import { getEventListeners } from "node:events";
import GameView from "../../src/views/vue/components/GameView.vue";
import { playHost } from "../../src/views/vue/bridge/usePlaySurface";
import { createWebPlay } from "../../src/platforms/web/host/createWebHost";
import { SceneLibrary } from "../../src/platforms/web/assets/scenes";
import { audio } from "../../src/platforms/web/audio/audio";
import { DEFAULT_SETTINGS } from "../../src/engine/persistence/settings";
import { manifest, program, scene, scenes, setup } from "../portable/memory";
import * as runtime from "../../src/platforms/web/runtime";
import { createApp, ElementStub, environments } from "./renderer";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
test("keyed GameView releases global listeners, pending scenes and real diagnostics", async () => {
  const targets = environments();
  vi.spyOn(audio, "ensure").mockReturnValue(null);
  const prepared = new SceneLibrary(manifest);
  const load = vi.spyOn(prepared, "load").mockImplementation(() => new Promise(() => {}));
  const counts = () =>
    targets.flatMap((target) =>
      [
        "resize",
        "visibilitychange",
        "pagehide",
        "pageshow",
        "pointerdown",
        "keydown",
        "fullscreenchange",
        "change",
        "blur",
        "click",
      ].map((type) => getEventListeners(target, type).length),
    );
  const before = counts();
  for (let playId = 1; playId <= 3; playId++) {
    const root = new ElementStub("root");
    const app = createApp(() =>
      h(GameView, {
        manifest,
        prepared,
        playId,
        startScene: "1001",
        settings: DEFAULT_SETTINGS,
        onExit: vi.fn(),
        onSettings: vi.fn(),
      }),
    );
    app.provide(playHost, createWebPlay);
    try {
      app.mount(root);
      await nextTick();
      expect(root.find("stage")).toBeDefined();
      expect(window).toHaveProperty("__wa2Load");
      expect(counts()).not.toEqual(before);
    } finally {
      app.unmount();
    }
    await nextTick();
    expect(load.mock.calls[playId - 1][1].aborted).toBe(true);
    expect(window).not.toHaveProperty("__wa2Load");
    expect(counts()).toEqual(before);
  }
});

test.each([false, true])("pagehide after a hidden profile replacement (replay=%s)", async (replay) => {
  environments();
  const { db, durable, tab } = setup();
  const other = setup(durable).db;
  vi.spyOn(runtime, "persistence", "get").mockReturnValue(db);
  vi.spyOn(audio, "ensure").mockReturnValue(null);
  const suspend = vi.spyOn(audio, "suspend").mockImplementation(() => {});
  const prepared = new SceneLibrary(manifest);
  prepared.commit({ id: scene, txt: ",first,second", program });
  const canvas = document.createElement("canvas");
  const host = createWebPlay(
    {
      manifest,
      prepared,
      playId: 1,
      startScene: scene,
      settings: DEFAULT_SETTINGS,
      replay,
      onExit: vi.fn(),
      onSettings: vi.fn(),
    },
    { canvas: () => canvas, reading: () => null, fullscreen: vi.fn(), sample: vi.fn() },
  );
  try {
    host.mount();
    await vi.waitFor(() => expect(host.binding.read().line).toBeTruthy());
    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event("visibilitychange"));
    if (replay) expect([durable.writes, tab.writes]).toEqual([0, 0]);
    else expect(tab.get("wa2.resume")).not.toBeNull();

    (await other.previewProfile(setup().db.exportProfileSnapshot(), scenes)).restore();
    const writes = durable.writes;
    window.dispatchEvent(new Event("pagehide"));
    expect(tab.get("wa2.resume")).toBeNull();
    expect(durable.writes).toBe(writes);
    if (replay) expect(tab.writes).toBe(0);
    expect(suspend).toHaveBeenCalledOnce();
  } finally {
    host.dispose();
  }
});
