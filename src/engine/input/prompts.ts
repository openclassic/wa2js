import type { Reader } from "./types.ts";
import type { InputPrefs } from "../core/inputPrefs.ts";

export const gestureNames = { up: "上滑", down: "下滑", left: "左滑", right: "右滑" };
export const actionNames = {
  none: "无操作",
  log: "查看历史",
  hide: "隐藏对白",
  advance: "继续阅读",
  menu: "打开菜单",
  auto: "自动阅读",
  skip: "跳过",
  fullscreen: "全屏",
  quickSave: "快速存档",
  quickLoad: "快速读档",
};

export const glyphs = {
  xbox: ["A", "B", "X", "Y", "LB", "RB", "LT", "RT"],
  ps: ["×", "○", "□", "△", "L1", "R1", "L2", "R2"],
  switch: ["B", "A", "Y", "X", "L", "R", "ZL", "ZR"],
  position: ["下键", "右键", "左键", "上键", "左肩", "右肩", "左扳机", "右扳机"],
};

export function promptMode(reader?: Reader) {
  if (reader?.movie) return "movie";
  if (reader?.hidden) return "hidden";
  if (reader?.choices.length) return "choice";
  if (reader?.auto) return "auto";
  if (reader?.skip) return "skip";
  return "reading";
}

interface PromptContext {
  device: "gamepad" | "keyboard" | "pointer";
  overlay?: { title: boolean; editing: boolean; label?: string; more: boolean; pages: boolean };
  mode?: ReturnType<typeof promptMode>;
  movieAction?: string;
}

export function padPrompt(style: InputPrefs["prompts"], state: PromptContext) {
  if (state.device !== "gamepad") return "";
  const [a, b, x, , lb, rb, lt, rt] = glyphs[style];
  const { overlay } = state;
  if (overlay) {
    if (overlay.editing) return a + " 确认 · " + b + " 取消";
    return (
      a +
      " " +
      (overlay.label || "选择") +
      (overlay.more ? " · " + x + " 更多" : "") +
      (overlay.pages ? " · " + lt + "/" + rt + " 翻页" : "") +
      (overlay.title ? "" : " · " + b + " 返回")
    );
  }
  if (state.mode === "movie") return a + " " + (state.movieAction || "跳过影片") + " · " + b + " 跳过";
  if (state.mode === "hidden") return a + " 恢复";
  if (state.mode === "choice") return a + " 选择";
  if (state.mode === "auto") return a + " 暂停自动阅读";
  if (state.mode === "skip") return a + " 暂停跳过";
  return a + " 继续 · " + lb + " 自动 · " + rb + " 按住跳过";
}
