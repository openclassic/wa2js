// @vitest-environment vue-client
import { test, expect, vi, afterEach } from "vite-plus/test";
import { h, nextTick, ref } from "vue";
import ReadingLayer from "../../src/views/vue/components/ReadingLayer.vue";
import { readingKey } from "../../src/views/vue/bridge/useReadingLayout";
import { ReadingState } from "../../src/engine/reading/readingState";
import { DEFAULT_SETTINGS } from "../../src/engine/persistence/settings";
import { createApp, ElementStub, environments } from "./renderer";

const novel = {
  text: "abc",
  scene: "5000",
  textLen: 3,
  novel: true,
  start: 0,
  speaker: null,
  runs: [],
  read: false,
  skipped: false,
  excerpt: "abc",
  paragraph: 0,
  paragraphs: 1,
};

afterEach(() => {
  vi.unstubAllGlobals();
});
test("real ReadingLayer reveals the fixed layout, publishes novel bottom and focuses enabled rows", async () => {
  environments();
  const root = new ElementStub("root");
  const choice = { value: 3, text: "yes" };
  const size = ref(100);
  const offset = vi.fn();
  const line = novel;
  const layer = ref<InstanceType<typeof ReadingLayer>>();
  const app = createApp(() =>
    h(ReadingLayer, {
      ref: layer,
      line,
      choices: [choice],
      rows: [
        { choice: { text: "no", value: 1 }, prefix: "", seen: false },
        { choice, prefix: "", seen: false },
      ],
      selected: 0,
      dispatch: vi.fn(),
      interruptible: false,
      canReplay: false,
      hidden: false,
      blocked: false,
      typography: { ...DEFAULT_SETTINGS, textSize: size.value },
      onReadOffset: offset,
    }),
  );
  try {
    app.mount(root);
    await nextTick();
    expect(root.children[0].props["data-enlarged"]).toBeUndefined();
    size.value = 150;
    await nextTick();
    expect(root.children[0].props["data-enlarged"]).toBe(true);
    const body = root.find("dialogue-body")!;
    body.scrollTop = 60;
    expect(layer.value!.readOffset()).toBeUndefined();
    layer.value!.reveal(3);
    body.scrollTop = 210;
    body.dispatchEvent(new Event("scroll"));
    body.dispatchEvent(new Event("scrollend"));
    expect(offset).toHaveBeenCalledWith(line, 3);
    expect(layer.value!.readOffset()).toBe(3);
    layer.value!.focusChoice(0);
    expect(root.find("story-choices")!.querySelectorAll()[0].focus).toHaveBeenCalledOnce();
  } finally {
    app.unmount();
  }
});

test("attaching a novel layout publishes a page turn queued before layout", async () => {
  environments();
  const root = new ElementStub("root");
  const reading = new ReadingState(1);
  const offset = vi.fn();
  const line = { ...novel, readOffset: 0 };
  const ready = ref(false);
  const app = createApp(() =>
    h(ReadingLayer, {
      line: ready.value ? line : novel,
      choices: [],
      rows: [],
      selected: 0,
      dispatch: vi.fn(),
      interruptible: false,
      canReplay: false,
      hidden: false,
      blocked: false,
      typography: DEFAULT_SETTINGS,
      onReadOffset: offset,
    }),
  );
  app.provide(readingKey, reading);
  try {
    app.mount(root);
    root.find("dialogue-body")!.scrollHeight = 180;
    reading.begin(line);
    expect(reading.page()).toBe(true);
    ready.value = true;
    await nextTick();
    expect(reading.readOffset()).toBe(3);
    expect(offset).toHaveBeenCalledExactlyOnceWith(line, 3);
  } finally {
    app.unmount();
  }
});
