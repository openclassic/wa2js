// @vitest-environment vue-client
import { test, expect, vi, afterEach } from "vite-plus/test";
import { h, nextTick } from "vue";
import { createApp as engine } from "../../src/engine";
import App from "../../src/views/vue/App.vue";
import { shellKey } from "../../src/views/vue/bridge/app";
import { playHost } from "../../src/views/vue/bridge/usePlaySurface";
import { createWebHost } from "../../src/platforms/web/host/createWebHost";
import { SceneLibrary } from "../../src/platforms/web/assets/scenes";
import { audio } from "../../src/platforms/web/audio/audio";
import { createApp, ElementStub, environments } from "./renderer";
import { manifest, setup } from "../portable/memory";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function button(root: ElementStub, label: string): ElementStub | undefined {
  if (root.tag === "button" && root.props["aria-label"] === label) return root;
  for (const child of root.children) {
    const match = button(child, label);
    if (match) return match;
  }
}
function rootFixture() {
  const [win, doc] = environments();
  Object.assign(win, { matchMedia });
  Object.assign(doc, { body: new ElementStub("body") });
  Object.assign(ElementStub.prototype, {
    getContext: () => null,
    remove() {},
    removeAttribute() {},
    showModal() {},
    close() {},
    isConnected: true,
  });
  vi.spyOn(audio, "ensure").mockReturnValue(null);
  vi.spyOn(SceneLibrary.prototype, "load").mockImplementation(() => new Promise(() => {}));
  const host = createWebHost();
  const { db } = setup();
  const shell = engine({
    ...host,
    db,
    ready: () => {},
    navigation: () => null,
    location: () => {},
    listen: () => () => {},
    loadManifest: async () => ({ ...manifest, movies: { "000": "start.mp4" } }),
  });
  const root = new ElementStub("root");
  const app = createApp(() => h(App));
  app.provide(shellKey, shell);
  app.provide(playHost, host.surface);
  app.directive("focus", {
    mounted(el, { value }) {
      if (value !== false) el.focus();
    },
  });
  async function click(el?: ElementStub) {
    expect(el).toBeDefined();
    Object.assign(doc, { activeElement: el });
    (el!.props.onClick as (event: object) => void)({ currentTarget: el });
    await nextTick();
  }
  return { app, root, shell, db, click };
}
test("Coda explains preview until CC main route flag 21 is earned", async () => {
  const { app, root, shell, db, click } = rootFixture();
  try {
    app.mount(root);
    await nextTick();
    await nextTick();
    await click(button(root, "章节选择"));
    const coda = () => button(root, "Coda 篇")!.children[1];
    expect(coda().children.map((node) => node.text)).toEqual([
      "预览 · 0 / 4",
      "通关 CC 主线解锁 · 预览不计入收集",
    ]);
    db.unlock([21]);
    shell.onHost({ type: "refresh" });
    await nextTick();
    expect(root.find("chapter-preview")).toBeUndefined();
    expect(coda().children.map((node) => node.text)).toEqual(["已解锁", "结局 0 / 4"]);
  } finally {
    app.unmount();
  }
});
test("production root restores overlay focus and rejects late events from replaced readers", async () => {
  const { app, root, shell, click } = rootFixture();
  try {
    app.mount(root);
    await nextTick();
    await nextTick();
    expect(root.find("title-wrap")).toBeDefined();
    const logo = root.find("startup-link")!;
    await click(logo);
    expect(root.find("overlay startup")).toBeDefined();
    shell.root.send({ type: "back" });
    await nextTick();
    expect(logo.focus).toHaveBeenCalled();
    const gallery = button(root, "回想")!;
    await click(gallery);
    expect(root.find("overlay album-overlay")).toBeDefined();
    const old = shell.gallery!;
    await click(findBack(root));
    await nextTick();
    expect(gallery.focus).toHaveBeenCalled();
    expect(old.send({ type: "category", id: "music" })).toBe(false);
    await click(button(root, "开始游戏"));
    expect(root.find("stage")).toBeDefined();
    const reader = shell.play!;
    shell.onHost({ type: "navigate", scene: "1001" });
    await nextTick();
    reader.send({ type: "exit" });
    expect(shell.play!.read().playId).toBe(2);
    shell.play!.send({ type: "exit" });
    await nextTick();
    expect(root.find("title-wrap")).toBeDefined();
  } finally {
    app.unmount();
  }
});
function findBack(root: ElementStub): ElementStub | undefined {
  if (root.props["data-back"] !== undefined) return root;
  for (const child of root.children) {
    const found = findBack(child);
    if (found) return found;
  }
}
