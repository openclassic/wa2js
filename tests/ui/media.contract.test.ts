// @vitest-environment vue-client
import { h, nextTick, ref } from "vue";
import { expect, test, vi } from "vite-plus/test";
import StoryMovie from "../../src/views/vue/components/StoryMovie.vue";

import { createApp, ElementStub } from "./renderer";
test("StoryMovie retains its inactive decoder and completes once across ended and click", async () => {
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
  vi.stubGlobal("window", new EventTarget());
  const root = new ElementStub("root"),
    inactive = ref(true),
    onFinish = vi.fn();
  const app = createApp(() => h(StoryMovie, { src: "opening.mp4", inactive: inactive.value, onFinish }));
  try {
    app.mount(root);
    await nextTick();
    const surface = root.children[0],
      video = surface.children[0];
    expect(video.tag).toBe("video");
    video.dispatchEvent(new Event("ended"));
    expect(onFinish).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
    inactive.value = false;
    await nextTick();
    expect(root.children[0].children[0]).toBe(video);
    expect(video.play).toHaveBeenCalledOnce();
    video.dispatchEvent(new Event("ended"));
    (surface.props.onClick as (e: unknown) => void)({
      stopPropagation() {},
      currentTarget: {
        closest() {
          return null;
        },
      },
    });
    expect(onFinish).toHaveBeenCalledOnce();
  } finally {
    app.unmount();
    vi.unstubAllGlobals();
  }
});
