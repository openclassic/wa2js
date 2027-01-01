import { expect, test, vi } from "vite-plus/test";
import { padPrompt, type HoldSource, type SceneData } from "../../src/engine";
import { loadScene, session } from "../helpers/headlessHarness";

async function crossing(source: HoldSource | "locked") {
  let resume!: (scene: SceneData) => void;
  const pending = new Promise<SceneData>((resolve) => {
    resume = resolve;
  });
  const game = session({ hasRead: () => true, loadScene: (id) => (id === "1002" ? pending : loadScene(id)) });
  game.dispatch({ type: "reducedMotion", enabled: true });
  await game.start("1001");
  game.dispatch({ type: "movieEnded" });
  game.dispatch(source === "locked" ? { type: "toggleSkip" } : { type: "startHeldSkip", source });
  for (let i = 0; i < 200 && !game.loading; i++) game.tick(160);
  expect(game.runner!.scene).toBe("1001");
  expect(game.loading).toBe(true);
  expect(game.skip).toBe(true);
  return {
    game,
    async finish() {
      resume(loadScene("1002"));
      await pending;
      expect(game.loading).toBe(false);
      expect(game.runner!.scene).toBe("1002");
      expect(game.runner!.idx).toBe(16);
    },
  };
}

for (const source of ["ctrl", 0] as const) {
  test(`release ${source} during 1001 → 1002 stops only its own hold`, async () => {
    const { game, finish } = await crossing(source);
    game.dispatch({ type: "stopHeldSkip", source: source === "ctrl" ? 0 : "ctrl" });
    expect(game.heldSkip).toBe(source);
    game.dispatch({ type: "stopHeldSkip", source });
    expect(game.skip).toBe(false);
    game.dispatch({ type: "toggleSkip" });
    expect(game.skip).toBe(false);
    await finish();
    game.tick(320);
    expect(game.runner!.idx).toBe(16);
  });
}

test("a lock survives scene transfer, blur and stale releases", async () => {
  const { game, finish } = await crossing("locked");
  game.dispatch({ type: "stopHeldSkip" });
  await finish();
  game.dispatch({ type: "stopHeldSkip", source: 0 });
  expect(game.skip).toBe(true);
  game.tick(320);
  expect(game.runner!.idx).toBe(23);
});

test("releasing after loading preserves a newly toggled lock", async () => {
  const { game, finish } = await crossing(0);
  await finish();
  game.dispatch({ type: "toggleSkip" });
  game.dispatch({ type: "stopHeldSkip", source: 0 });
  expect(game.heldSkip).toBeUndefined();
  expect(game.skip).toBe(true);
  game.dispatch({ type: "toggleSkip" });
  expect(game.skip).toBe(false);
});

test("a failed transfer clears the hold before retry", async () => {
  let retry: (() => void) | undefined;
  const game = session({
    hasRead: () => true,
    loadScene(id) {
      if (id === "1002" && !retry) throw new Error("offline");
      return loadScene(id);
    },
    sceneFailed(id, error, _invalid, resume) {
      expect(id).toBe("1002");
      expect(error).toEqual(new Error("offline"));
      retry = resume;
    },
  });
  game.dispatch({ type: "reducedMotion", enabled: true });
  await game.start("1001");
  game.dispatch({ type: "movieEnded" });
  game.dispatch({ type: "startHeldSkip", source: "ctrl" });
  game.tick(30000);
  expect(game.heldSkip).toBeUndefined();
  expect(game.loading).toBe(true);
  retry!();
  expect(game.runner!.scene).toBe("1002");
  game.tick(320);
  expect(game.runner!.idx).toBe(16);
});

test("blur releases during loading and the last disconnected pad clears using-pad", async () => {
  const { game, finish } = await crossing("ctrl");
  const win = Object.assign(new EventTarget(), { clearTimeout });
  const classes = new Set<string>();
  const hint = { textContent: "", remove() {} };
  const body = {
    append() {},
    classList: {
      add: classes.add.bind(classes),
      remove: classes.delete.bind(classes),
      contains: classes.has.bind(classes),
    },
  };
  const doc = Object.assign(new EventTarget(), {
    body,
    hasFocus: () => true,
    createElement: () => hint,
    querySelectorAll: () => [],
    querySelector: () => null,
  });
  const pad = { index: 0, mapping: "standard", connected: true, axes: [0, 0], buttons: [{ pressed: false }] };
  let frame!: FrameRequestCallback;
  vi.stubGlobal("history", {});
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("navigator", { getGamepads: () => [pad] });
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    frame = fn;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  try {
    const { installControls, bindController } = await import("../../src/platforms/web/input/controller");
    const stop = installControls(() => {});
    const unbind = bindController(game, (action) => game.dispatch(action));
    expect(game.skip).toBe(true);
    win.dispatchEvent(new Event("blur"));
    expect(game.skip).toBe(false);
    await finish();
    frame(0);
    expect(classes.has("using-pad")).toBe(false);
    pad.buttons[0].pressed = true;
    frame(16);
    expect(classes.has("using-pad")).toBe(true);
    pad.connected = false;
    frame(32);
    expect(classes.has("using-pad")).toBe(false);
    expect(hint.textContent).toBe("");
    unbind();
    stop();
  } finally {
    vi.unstubAllGlobals();
  }
});

test("controller prompts follow device, mode, movie, choice and topmost overlay", () => {
  const device = "gamepad";
  expect(padPrompt("xbox", { device: "keyboard" })).toBe("");
  expect(padPrompt("ps", { device, mode: "movie", movieAction: "播放" })).toBe("× 播放 · ○ 跳过");
  expect(padPrompt("switch", { device, mode: "choice" })).toBe("↑ ↓ 选择 · B 确认");
  expect(padPrompt("xbox", { device, mode: "hidden" })).toBe("A 恢复");
  expect(padPrompt("xbox", { device, mode: "auto" })).toBe("A 暂停自动阅读");
  expect(padPrompt("xbox", { device, mode: "skip" })).toBe("A 暂停跳过");
  expect(
    padPrompt("xbox", {
      device,
      mode: "choice",
      overlay: {
        title: false,
        editing: false,
        label: "读档",
        more: true,
        pages: true,
      },
    }),
  ).toBe("A 读档 · X 更多 · LT/RT 翻页 · B 返回");
});
