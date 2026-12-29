// @vitest-environment vue-client
import { createRenderer, h, nextTick, ref } from "vue";
import { expect, test, vi } from "vite-plus/test";
import StoryMovie from "../../src/output/ui/StoryMovie.vue";

class ElementStub extends EventTarget {
  parent: ElementStub | null = null;
  children: ElementStub[] = [];
  props: Record<string, unknown> = {};
  tag: string;
  constructor(tag: string) {
    super();
    this.tag = tag;
  }
  play = vi.fn(async () => {});
  pause = vi.fn();
  canPlayType() {
    return "";
  }
  hasAttribute() {
    return false;
  }
}
const { createApp } = createRenderer<ElementStub, ElementStub>({
  patchProp(node, key, _, value) {
    node.props[key] = value;
  },
  insert(node, parent) {
    node.parent = parent;
    parent.children.push(node);
  },
  remove(node) {
    if (node.parent) node.parent.children = node.parent.children.filter((n) => n !== node);
  },
  createElement: (tag) => new ElementStub(tag),
  createText: () => new ElementStub("text"),
  createComment: () => new ElementStub("comment"),
  setText() {},
  setElementText() {},
  parentNode: (node) => node.parent,
  nextSibling: () => null,
});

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
