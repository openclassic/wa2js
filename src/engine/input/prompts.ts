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
  if (state.mode === "choice") return "↑ ↓ 选择 · " + a + " 确认";
  if (state.mode === "auto") return a + " 暂停自动阅读";
  if (state.mode === "skip") return a + " 暂停跳过";
  return a + " 继续 · " + lb + " 自动 · " + rb + " 按住跳过";
}

import { directions } from "../core/inputPrefs.ts";
export function guideSections(coarse: boolean, { enabled, swipe, keys, rightClick, prompts }: InputPrefs) {
  const [a, b, x, y, lb, rb, lt, rt] = glyphs[prompts];
  const gestures = directions
    .filter((dir) => swipe[dir] !== "none")
    .map((dir) => gestureNames[dir] + actionNames[swipe[dir]]);
  const sections = [
    [
      "键盘与鼠标",
      [
        ["单击 / 空格 / 回车 / →", "显示整句、翻页或继续。自动与跳过模式中可暂停。"],
        ["↑ ↓ / 回车", "移动焦点，按回车确认选项。空格不会选择分支。菜单中也可用 Tab 切换。"],
        ["Page Up / Page Down", "翻回上一页或向前阅读。遇到分支会停下，回退后可以重新选择。"],
        ["右键", rightClick === "hide" ? "隐藏或恢复对白与工具栏。" : "打开菜单。"],
        ["下滚 / 按住 Ctrl", "继续阅读 / 暂时跳过。"],
        ["上滚 / " + keys.log.toUpperCase(), "打开历史。滚轮浏览，右键或 Esc 返回。"],
        ["Ctrl + F / ⌘ + F", "在历史中查找台词或角色。回车定位到第一条结果。"],
        ["Esc", "打开菜单或关闭当前窗口。"],
        [(keys.auto + " / " + keys.skip).toUpperCase(), "切换自动阅读或跳过。默认保护未读剧情。"],
        [(keys.hide + " / " + keys.fullscreen).toUpperCase(), "隐藏对白或切换全屏。"],
        [
          (keys.quickSave + " / " + keys.quickLoad).toUpperCase(),
          "快速存档或快速读档。快读前的进度可在「自动与备份」找回。",
        ],
        ["F1 / ?", "查看或关闭操作说明。"],
      ],
    ],
    [
      "触摸",
      [
        ["轻触", "显示整句或继续。点选分支，点声波图标重听。"],
        ["工具栏", "横屏时优先放在右侧黑边。看到「···」时轻触展开，点空白处收起。"],
        ["滑动手势", enabled && gestures.length ? gestures.join("，") + "。" : "已关闭。"],
        ["长按", "按住对白或分支再松手，不会推进或确认选择。"],
        ["快速存读", "在菜单中快速存档或读档。覆盖前的快速存档会移入「自动与备份」。"],
        ["双指缩放", "放大后可单指平移。缩回原大小后恢复滑动手势。"],
        ["长段落", "在正文内滑动查看，或轻触逐页阅读。"],
      ],
    ],
    [
      "手柄",
      [
        ["十字键 / 左摇杆", "移动焦点，左右调节滑块或切换选项。按住可连续移动。"],
        ["阅读方向", "上查看历史，下进入工具栏。"],
        [a, "显示整句、继续或跳过影片。分支出现后，先按上或下再确认，连按确认不会误选。"],
        [b, "恢复对白、停止自动或快进、打开菜单。窗口内返回，影片中跳过。"],
        [x + " / " + y, "打开历史或更多操作 / 隐藏或恢复对白。"],
        [lb + " / " + rb, "切换自动阅读 / 按住跳过（默认保护未读剧情）。窗口内切换标签页。"],
        [lt + " / " + rt, "上一句 / 重播语音。历史与手册中翻页，查看原图时切换图片。"],
        ["Start / Select（View）", "打开或关闭菜单 / 查看或关闭操作说明。"],
      ],
    ],
  ] as const;
  const [keyboard, touch, pad] = sections;
  return coarse ? [touch, keyboard, pad] : sections;
}
