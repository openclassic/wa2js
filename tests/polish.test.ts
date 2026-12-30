import { createRenderer, defineComponent, h, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { describe, expect, test, vi } from "vite-plus/test";
import { categorizeAsset } from "../tools/build_dist_pack";
import { session, manifest } from "./helpers/headlessHarness";
import {
  TITLE_BGM_FADE_IN_MS,
  TITLE_BGM_FADE_OUT_MS,
  TITLE_BGM_TRACK,
  TitleBgmController,
  titleBgmUrls,
  type TitleBgmAudio,
} from "../src/engine/media/titleBgm";

interface StubNode {
  parent: StubNode | null;
  children: StubNode[];
}
const stubNode = (): StubNode => ({ parent: null, children: [] });
const { createApp } = createRenderer<StubNode, StubNode>({
  patchProp() {},
  insert(el, parent) {
    el.parent = parent;
    parent.children.push(el);
  },
  remove(el) {
    if (!el.parent) return;
    el.parent.children = el.parent.children.filter((c) => c !== el);
    el.parent = null;
  },
  createElement: stubNode,
  createText: stubNode,
  createComment: stubNode,
  setText() {},
  setElementText() {},
  parentNode: (node) => node.parent,
  nextSibling: () => null,
});

function createPlayer() {
  let bgm: string | null = null;
  const events: string[] = [];
  const playBgm = vi.fn((url: string, fadeMs?: number) => {
    bgm = url;
    events.push(`play:${url}:${fadeMs}`);
  });
  const stop = vi.fn((key: string, fadeMs?: number) => {
    if (key === "bgm") bgm = null;
    events.push(`stop:${key}:${fadeMs}`);
  });
  const stopAll = vi.fn(() => {
    bgm = null;
    events.push("stopAll");
  });
  const resume = vi.fn(() => {
    events.push("resume");
  });
  const player: TitleBgmAudio & {
    playBgm: typeof playBgm;
    stop: typeof stop;
    stopAll: typeof stopAll;
    resume: typeof resume;
    events: string[];
    setBgm(url: string | null): void;
  } = {
    state: () => ({ bgm }),
    playBgm,
    stop,
    stopAll,
    resume,
    events,
    setBgm(url) {
      bgm = url;
    },
  };
  return player;
}

describe("Task 1: PC-original read-line bookmark semantics", () => {
  test("unseen lines stay unread while on screen and only become read after leaving", async () => {
    const game = session();
    await game.start("2003");
    while (!game.line) game.dispatch({ type: "advance" });

    expect(game.reveal).toBeLessThan(game.line!.textLen);
    expect(game.line!.read).toBe(false);
    const firstText = game.line!.text;

    // Completing reveal on screen must NOT mark the line read yet.
    game.dispatch({ type: "advance" });
    expect(game.line!.text).toBe(firstText);
    expect(game.reveal).toBe(game.line!.textLen);
    expect(game.line!.read).toBe(false);

    // Advancing off line 0 marks line 0 read; newly displayed line 1 is unread.
    game.dispatch({ type: "advance" });
    expect(game.line!.text).not.toBe(firstText);
    expect(game.line!.read).toBe(false);

    // Rewinding back to line 0 shows it as already read.
    game.dispatch({ type: "rewind", index: 0 });
    expect(game.line!.text).toBe(firstText);
    expect(game.line!.read).toBe(true);
  });

  test("re-reading via second pass or save load reports previously read lines accurately", async () => {
    const game = session();
    game.dispatch({ type: "reducedMotion", enabled: true });
    await game.start("2003");

    const line0Save = game.captureSave()!;
    expect(game.line!.read).toBe(false);

    game.dispatch({ type: "advance" });
    const line1Save = game.captureSave()!;
    expect(game.line!.read).toBe(false);

    await game.restoreSave(line0Save);
    expect(game.line!.read).toBe(true);

    await game.restoreSave(line1Save);
    expect(game.line!.read).toBe(false);

    await game.start("2003");
    expect(game.line!.read).toBe(true);
    game.dispatch({ type: "advance" });
    expect(game.line!.read).toBe(false);
  });
});

describe("Task 3: Title BGM lifecycle, Vue handoff & boot-audio packaging", () => {
  test("resolves official PC WA2 Title BGM track 31 and packs both files into boot audio", () => {
    expect(TITLE_BGM_TRACK).toBe(31);
    const urls = titleBgmUrls(manifest);
    expect(urls).toEqual(["assets/audio/bgm/root/bgm00052.ogg", "assets/audio/bgm/root/bgm00053.ogg"]);
    for (const url of urls!) {
      expect(url).toBeTypeOf("string");
      expect(categorizeAsset(url!)).toEqual({ category: "bgm", chunkGroup: "boot" });
    }
  });

  test("Vue GameView -> Title transition stops scene audio in onBeforeUnmount before Title BGM starts", async () => {
    const player = createPlayer();
    const ctrl = new TitleBgmController(player);
    const screen = ref<"title" | "game">("game");

    const FakeGameView = defineComponent({
      setup() {
        player.setBgm("assets/audio/bgm/root/bgm00000.ogg");
        onBeforeUnmount(() => player.stopAll());
        return () => h("div");
      },
    });
    const FakeTitle = defineComponent({
      setup: () => () => h("div"),
    });
    const Root = defineComponent({
      setup() {
        watch(
          screen,
          (value) =>
            ctrl.sync({
              screen: value,
              overlay: null,
              startupMovie: false,
              bgmVolume: 0.8,
              manifest,
            }),
          { flush: "post", immediate: true },
        );
        return () => (screen.value === "game" ? h(FakeGameView) : h(FakeTitle));
      },
    });

    const app = createApp(Root);
    app.mount(stubNode());
    await nextTick();
    expect(player.state().bgm).toBe("assets/audio/bgm/root/bgm00000.ogg");

    // Exit GameView back to Title: stopAll must happen strictly before Title BGM starts.
    screen.value = "title";
    await nextTick();
    expect(player.events).toEqual([
      "stopAll",
      `play:assets/audio/bgm/root/bgm00052.ogg:${TITLE_BGM_FADE_IN_MS}`,
    ]);
    expect(player.state().bgm).toBe("assets/audio/bgm/root/bgm00052.ogg");

    app.unmount();
  });

  test("handles volume, autoplay unlock, immediate StartupMovie stop, Gallery, and GameView handoffs", () => {
    const player = createPlayer();
    const ctrl = new TitleBgmController(player);

    // Cold load with auto-open StartupMovie defers Title BGM; closing starts it.
    ctrl.sync({ screen: "title", overlay: null, startupMovie: true, bgmVolume: 0.8, manifest });
    expect(player.playBgm).not.toHaveBeenCalled();

    ctrl.sync({ screen: "title", overlay: null, startupMovie: false, bgmVolume: 0.8, manifest });
    expect(player.playBgm).toHaveBeenCalledTimes(1);
    expect(player.playBgm).toHaveBeenLastCalledWith(
      "assets/audio/bgm/root/bgm00052.ogg",
      TITLE_BGM_FADE_IN_MS,
      "assets/audio/bgm/root/bgm00053.ogg",
      true,
      1,
    );

    // Gesture unlock resumes without double-triggering, and recovers if bgm was cleared.
    ctrl.unlock();
    expect(player.resume).toHaveBeenCalledTimes(1);
    expect(player.playBgm).toHaveBeenCalledTimes(1);
    player.setBgm(null);
    ctrl.unlock();
    expect(player.playBgm).toHaveBeenCalledTimes(2);

    // Transition to StartupMovie stops immediately (0 ms) to prevent overlap with video.
    ctrl.sync({ screen: "title", overlay: null, startupMovie: true, bgmVolume: 0.8, manifest });
    expect(player.stop).toHaveBeenLastCalledWith("bgm", 0);

    // Back to Title, then Settings (stays active), then mute (fades out), then unmute.
    ctrl.sync({ screen: "title", overlay: "settings", startupMovie: false, bgmVolume: 0.8, manifest });
    expect(player.playBgm).toHaveBeenCalledTimes(3);
    ctrl.sync({ screen: "title", overlay: "settings", startupMovie: false, bgmVolume: 0, manifest });
    expect(player.stop).toHaveBeenLastCalledWith("bgm", TITLE_BGM_FADE_OUT_MS);
    ctrl.sync({ screen: "title", overlay: "settings", startupMovie: false, bgmVolume: 0.6, manifest });
    expect(player.playBgm).toHaveBeenCalledTimes(4);

    const gallery = {
      screen: "title",
      overlay: "gallery",
      startupMovie: false,
      bgmVolume: 0.6,
      manifest,
    } as const;
    ctrl.sync(gallery);
    expect(player.playBgm).toHaveBeenCalledTimes(4);
    expect(player.stop).toHaveBeenCalledTimes(2);
    // Music Room calls playBgm before publishing its state. Never stop the new owner.
    const galleryTrack = "assets/audio/bgm/root/bgm00000.ogg";
    player.setBgm(galleryTrack);
    ctrl.sync({ ...gallery, galleryTrack });
    ctrl.unlock();
    expect(player.state().bgm).toBe(galleryTrack);
    expect(player.stop).toHaveBeenCalledTimes(2);
    ctrl.sync({ screen: "game", overlay: null, startupMovie: false, bgmVolume: 0.6, manifest });
    expect(player.stop).toHaveBeenCalledTimes(2);

    // Closing Gallery back to Title resumes cleanly; explicit stop() prevents stale unlock restart.
    player.setBgm(null);
    ctrl.sync({ screen: "title", overlay: null, startupMovie: false, bgmVolume: 0.6, manifest });
    expect(player.playBgm).toHaveBeenCalledTimes(5);
    ctrl.stop();
    ctrl.unlock();
    expect(player.playBgm).toHaveBeenCalledTimes(5);
  });
});
