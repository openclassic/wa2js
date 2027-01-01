import { createRenderer } from "vue";
import { vi } from "vite-plus/test";
export class ElementStub extends EventTarget {
  parent: ElementStub | null = null;
  children: ElementStub[] = [];
  props: Record<string, unknown> = {};
  text = "";
  tag: string;
  constructor(tag: string) {
    super();
    this.tag = tag;
  }
  style = { setProperty: vi.fn() };
  dataset = {};
  scrollTop = 0;
  clientHeight = 90;
  clientWidth = 320;
  scrollHeight = 300;
  classList = { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() };
  toggleAttribute() {}
  focus = vi.fn();
  append(...nodes: ElementStub[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: ElementStub[]) {
    this.children = nodes;
  }
  querySelector() {
    return null;
  }
  querySelectorAll() {
    return this.children.filter((n) => n.tag === "button" && !n.props.disabled);
  }
  getBoundingClientRect() {
    return { top: 0, bottom: 90, height: 90 };
  }
  get parentElement() {
    return this.parent;
  }
  find(name: string): ElementStub | undefined {
    if (this.props.class === name) return this;
    for (const child of this.children) {
      const found = child.find(name);
      if (found) return found;
    }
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
export const { createApp } = createRenderer<ElementStub, ElementStub>({
  patchProp(node, key, _, value) {
    node.props[key] = value;
  },
  insert(node, parent, anchor) {
    node.parent = parent;
    if (anchor) parent.children.splice(parent.children.indexOf(anchor), 0, node);
    else parent.children.push(node);
  },
  remove(node) {
    if (node.parent) node.parent.children = node.parent.children.filter((n) => n !== node);
  },
  createElement: (tag) => new ElementStub(tag),
  createText: (text) => Object.assign(new ElementStub("text"), { text }),
  createComment: () => new ElementStub("comment"),
  setText(node, text) {
    node.text = text;
  },
  setElementText(node, text) {
    node.text = text;
    node.replaceChildren();
  },
  parentNode: (node) => node.parent,
  nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] ?? null,
});

export function environments() {
  const target = () => Object.assign(new EventTarget(), { querySelector: () => null });
  const win = Object.assign(target(), { setTimeout, clearTimeout });
  const doc = Object.assign(target(), {
    hidden: false,
    baseURI: "http://localhost/",
    createElement: (tag: string) => new ElementStub(tag),
    createTextNode: () => new ElementStub("text"),
    createDocumentFragment: () => new ElementStub("fragment"),
    createTreeWalker: () => ({ nextNode: () => null }),
    createRange: () => ({}),
  });
  const media = Object.assign(target(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("getComputedStyle", () => ({ lineHeight: "30px", getPropertyValue: () => "0" }));
  for (const name of ["ResizeObserver", "MutationObserver"])
    vi.stubGlobal(
      name,
      class {
        observe() {}
        disconnect() {}
      },
    );
  vi.stubGlobal(
    "requestAnimationFrame",
    vi.fn(() => 1),
  );
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  return [win, doc, media];
}
