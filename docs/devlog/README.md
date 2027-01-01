# wa2js 开发日志与排障手册

本目录记录 `wa2js` 从 PC 资源提取、脚本执行到浏览器呈现的关键取舍与历史 Bug。排查时先定位**第一处不一致**。例如过场慢一拍，先对齐脚本 PC 和 VM 更新次数，再比同一拍的像素。直接按视频帧号对齐，可能把调度差异误判成着色器错误。

---

## 里程碑总览

| 阶段 | 代表 Commit / 归档范围 | 核心交付 | 关键验证指标 |
| --- | --- | --- | --- |
| **基础架构与现代 UI** | `ae64520` → `ec8d1b9` → `a9ef65a` → `7664585` | 无头 GameSession、冬日玻璃 UI、Portable MVVM、Gallery | ES2022 零 DOM 编译、双宿主验证、182 条场景回放标签 |
| **原盘与双语** | `3398053` 打包基础 → 工作树 | 49 个 PAK 逆向、四阶段 BYOG、中日双文本库 | 187 对 BNR 字节一致、中文 71,135 行 / 0 缺字 |
| **逻辑与音频** | 工作树 | Unicorn x86-32、DirectSound 三总线、VM 帧与毫秒双时钟 | 49,563 项状态与向量比对 / 0 差异 |
| **画面对拍** | 工作树 | Wine32 D3D9 后台缓冲回读、过场封面、规则遮罩、翻页光标 | 39 对帧，IC 开场遮罩中点 MAE 1.873 → 0.526 |
| **省电与发布** | 工作树 | 按需唤醒、防空格误选、无素材引导与发布清理 | 5 个静止窗口均为 0 Hz rAF、0 次舞台写入、0 次手柄轮询 |
| **音频与阅读** | `bec89f1` → 工作树 | BGM 循环校时、双语圆体、电子小说排版 | 165 个音频文件、单个 WOFF2 覆盖 4,836 个码位、每页 40 字 × 15 行 |

按工程主题归档。表中“工作树”指 `7664585` 之后尚未提交的改动。原生地址按 **VA** 书写，`ImageBase = 0x400000`，例如 `0x45FC10` 对应 RVA `0x5FC10`。脚本 PC 是 BNR 内的字节偏移，浏览器场景索引另计。

---

## 核心架构决策速查

| 决策 | 约束与理由 | 实现 / 验证 |
| --- | --- | --- |
| 1280×720 基准画布 | 舞台与 ADV 共用坐标系，视口留边在外层处理 | `tools/test_classic_window.mjs` |
| 三目录 Portable MVVM | 引擎只依赖 ES2022，浏览器服务经端口注入，Vue 订阅视图模型 | `npm run test:arch` |
| 四阶段 BYOG | 原版游戏源 / 无损母带 / 优化资产包 / 发布分块包。共享 BNR 对应的场景流，只追加另一份文本 | `tools/byog/scripts.ts` |
| Unicorn 逻辑 Oracle | 执行原生处理器，逐步比 PC、栈、变量、等待与异常 | `npm run test:oracle` |
| Wine32 渲染 Oracle | 在 Present 前截源矩形，按忙等待 PC 与更新次数配对 | `npm run test:oracle:render` |
| 按需调度 | 活动舞台最多 60 Hz，静止时撤掉 rAF，定时事件单独唤醒 | `npm run test:energy` |

---

## 故障排查导航

| 症状 / 排查领域 | 优先查阅 | 精确代码与测试入口 |
| --- | --- | --- |
| 默认字号框体漂移、放大后压字 | [01 · ADV](01-architecture-and-modern-ui.md) | `src/views/vue/styles/classic-window.css`、`tools/test_classic_window.mjs` |
| 连拍空格进了分支 | [01 · 输入](01-architecture-and-modern-ui.md) | `src/platforms/web/input/bindings.ts`、`tools/test_choice_space.mjs` |
| 立绘破损、透明区变黑、SE 爆音 | [02 · 解包](02-byog-asset-pipeline-and-dual-locale.md) | `tools/byog/archive.ts`、`tools/byog/images.ts`、`tests/byog/formats.test.ts` |
| 中文错字、切换语言后读档失效 | [02 · 文本库](02-byog-asset-pipeline-and-dual-locale.md) | `src/engine/persistence/saveValidation.ts`、`tools/test_chinese.mjs`、`tools/oracle/browser.mjs` |
| 算式差一、等待提前、人声重叠 | [03 · 逻辑与音频](03-unicorn-vm-audio-and-dual-clock-oracle.md) | `src/engine/core/session.ts`、`tools/oracle/vectors.ts`、`tests/audio-sync.test.ts` |
| 封面快慢不一、遮罩晚一帧、旧图上先出台词 | [04 · 帧对拍](04-d3d9-render-oracle-and-visual-parity.md) | `src/engine/render/transitions.ts`、`tools/oracle/run_render.mjs`、`tools/test_wipe_skip.mjs` |
| 光标位置或图集错误、读字时持续重绘 | [04 · 光标](04-d3d9-render-oracle-and-visual-parity.md)、[05 · 调度](05-release-packaging-and-distribution.md) | `src/views/vue/bridge/usePageCue.ts`、`tools/test_energy_idle.mjs` |
| 干净检出后只有导入页 | [05 · 发布](05-release-packaging-and-distribution.md) | `src/views/vue/App.vue`、`src/views/vue/components/SetupScreen.vue`、`npm run test:unit` |
| 旋律像在短循环、缺字、小说换行提前 | [06 · 音频与阅读](06-audio-audit-rounded-font-and-novel-mode.md) | `tools/test_bgm_stalls.mjs`、`tools/test_novel_ui.mjs` |

---

## 子文档目录

1. [**01 — Portable MVVM 与冬日玻璃 UI**](01-architecture-and-modern-ui.md)
2. [**02 — 原盘逆向、四阶段 BYOG 与中日双语**](02-byog-asset-pipeline-and-dual-locale.md)
3. [**03 — Unicorn VM、三总线音频与双时钟**](03-unicorn-vm-audio-and-dual-clock-oracle.md)
4. [**04 — D3D9 帧缓冲对拍与演出还原**](04-d3d9-render-oracle-and-visual-parity.md)
5. [**05 — 静止省电、按需唤醒与开源发布**](05-release-packaging-and-distribution.md)
6. [**06 — BGM 全量核对、圆体子集与电子小说版式**](06-audio-audit-rounded-font-and-novel-mode.md)
