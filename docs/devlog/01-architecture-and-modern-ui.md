# 01 — Portable MVVM 与冬日玻璃 UI

- **对应里程碑**：冬日玻璃 `ec8d1b9`、原版窗口 `b452ece`、放大排版 `704f5e2`、引擎拆分 `b9e640b` → `a9ef65a`、Gallery `7664585`
- **回归入口**：[`tools/test_arch_boundaries.mjs`](../../tools/test_arch_boundaries.mjs)、`tests/portable/reference-host.test.ts`、`npm run test:choice-space`

---

## 1. Portable Clean MVVM 与 Ports & Adapters

从 `ae64520` 的无头 `GameSession` 到三目录拆分，最难迁移的是“谁决定下一步”。以播放语音为例，脚本决定通道与时机，宿主报告解码和启播状态，是否继续等仍由会话决定。把等待写进组件的音频回调，无头回放就失去了同一套语义。

| 边界 | 职责 | 变更时先查 |
| --- | --- | --- |
| `src/engine/` | `core/` 推进剧情，`app/` 编排会话，`vm/` 生成视图模型，`render/` 生成绘制计划 | `app/appShell.ts`、`app/playController.ts`、`ports/audio.ts`、`ports/stage.ts` |
| `src/platforms/web/` | 把物理输入、存储、Web Audio、Canvas 与浏览器时钟接上端口 | `host/createWebHost.ts`、`renderer/canvasStage.ts` |
| `src/views/vue/` | 经 `bridge/` 订阅状态、发送动作，组件负责焦点、布局与可访问性 | `App.vue`、`bridge/usePlaySurface.ts` |

`src/main.ts` 负责装配。迁移先抽核心与输入，再抽持久化、渲染、媒体、阅读分页，最后由 AppShell 接管外围 UI。验证新功能时，可先用 `tests/portable/referenceHost.ts` 提供宿主，再接真实浏览器。

**两道守卫**。当前实测 104 个可移植文件、0 条诊断。运行 `npm run test:arch`，`tsconfig.portable.json` 以 `lib: ["ES2022"]`、`types: []`、`strict: true`、`skipLibCheck: false` 编译全部引擎源码。AST 检查再追踪导入、重导出、动态导入与库引用，拦截 `globalThis` 和跨界依赖。Vue SFC 的两个脚本块也要解析，组件不能直接取 `AudioContext`、`localStorage`、`indexedDB` 或 `getContext`。

## 2. Winter-Glass 与原生 ADV 框几何

菜单用 `src/views/vue/styles/styles.css` 的半透明深蓝底（`--glass: rgb(13 40 66 / .77)`）统一层次。阅读框另由 `WindowPlate.vue` 叠原盘 `sys_00001`、`sys_00000`。调整菜单玻璃的透明度时，先确认有没有连带改变台词底板和雪纹。

桌面几何以 `k = min(w / 1280, h / 720)` 计算。令 `X = (w - 1280k) / 2`、`Y = (h - 720k) / 2`，下表可直接对照 `tools/test_classic_window.mjs` 的 `geometry()`。

| 对象 | 100% 字号约束 | 1280×720 下的结果 |
| --- | --- | --- |
| 底板 | 左边界 `X + 16k`，尺寸 `1248k × 208k` | 左 16，宽 1248，高 208 |
| 底边 | 相对视口底部留 `Y + max(16k, 44 - 0.14 × 208k)` | 顶边 496，底边 704 |
| 正文 | 相对底板左移入宽度的 21%，顶部下移高度的 24% | 起点约 (278.08, 545.92) |

**零漂移的约束是默认框体**。5 组桌面尺寸含 2560×1080 和 960×600，几何容差 0.08 CSS px。原生笔尖坐标与正文容器左上角不同。不要为对齐光标去改正文的百分比。

`ReadingLayer.vue` 与 `ReadingPreview.vue` 只在 `textSize > 100` 时设置 `data-enlarged`。`classic-window.css` 将放大规则限制在非竖屏、非小说页的 ADV 正文。排查时依次切换默认、放大、恢复默认，检查属性是否移除。写成字符串 `"false"` 仍会命中属性选择器。

## 3. Options 与 Gallery

| 改动 | 实现与容易回退的细节 |
| --- | --- |
| 四标签页 Options | `src/engine/vm/options.ts` 定义“阅读与显示 / 文字与播放 / 声音 / 操作”。`Overlays.vue` 发送 `tab` 动作，以页签和详情状态重建滚动区。预览与实读共用放大判定。 |
| Plan A 纯缩略图 | `Gallery.vue` 把图像留给网格，标题等信息由控件承载。`watchGrid()` 按滚动视口观察图片，恢复选中项时先 `focus({ preventScroll: true })`，越界才滚动。场景预览使用大图，搜索重排时要避免一次拉取多屏。 |
| 官方 OST 曲名 | `src/engine/data/bgmTitles.ts` 用 manifest ID 对照 AQUAPLUS 试听曲目。IC 与本篇可共用音频，CD 曲序不能当资源 ID。两版 EXE 的音乐室曲目表第 22 项均将 `028` 对应到《深愛》。 |
| 182 条防剧透回放标签 | `src/engine/data/sceneLabels.ts` 用时间、路线、章节生成短标题。IC 缺日历指令，只写到有依据的精度。`3014_` 子程序按第二张日历后的 1 月 27 日处理。检查 `tools/test_scene_library.mjs` 与 `tools/test_gallery.mjs`。 |

## 4. 防止连按空格或手柄确认键误选分支

键鼠、触屏和手柄最终驱动同一会话。鼠标点击与触摸由 `src/platforms/web/input/gestures.ts` 跟踪按下时的台词、选项与指针，拖动、长按、连点和滑动交给 `src/engine/input/gesturesCore.ts` 判定。手柄在菜单中按空间位置移动焦点，确认动作与方向动作分开。排查手柄先看 `src/platforms/web/input/controller.ts` 的采样和焦点，再看 `src/engine/input/routeInput.ts` 的动作映射。

**手柄**。每次出现分支，连按确认键（A / ×）都不会选择。先用十字键或左摇杆按上、下移动焦点，再按确认。默认在第一项时按上即可聚焦第一项，只有一项时两个方向都有效。`gamepadCore.ts` 只为当前选项数组记录这次操作，读档、回退或进入下一处分支后都要重新按方向键。键盘回车、鼠标点击和触摸可直接确认。

**空格复现**。按住 Space 送出分支前最后一句。选项挂载后用方向键把焦点移到原生 `button`，再松开 Space。即使逻辑层从未派发 `choose`，浏览器仍可能在 `keyup` 合成 `click`。

1. **逻辑层**。有选项时 `routeInput.ts` 对空格和 PageDown 返回 `consume`。上下键只高亮并移动焦点，左右键被消费，Enter 才确认。
2. **宿主层**。`src/platforms/web/input/bindings.ts` 在过滤 `repeat` 前执行 `guardSpace()`，同时监听 `keyup`。匹配 `key === " "` 或 `code === "Space"`，在可见剧情选项上调用 `preventDefault()`。面板、弹窗继续使用原生键盘行为。

`tools/test_choice_space.mjs` 分别覆盖有焦点与无焦点，跨越选项挂载连续按下 6 次，松开再完整按 6 次，并补发 `key: "Unidentified"`。验收要同时看到 **3 个选项仍在、自动存档字节串不变、Enter 仍可确认**。仅检查屏幕仍有按钮会漏掉存档副作用。
