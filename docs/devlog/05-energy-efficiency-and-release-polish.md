# 05 — 静止省电、按需唤醒与开源发布

- **对应里程碑**：冷启动优化 `23f9337`、按需调度与 BYOG 发布工作树
- **核心代码**：`src/platforms/web/host/lifecycle.ts`、`src/engine/app/frameLoop.ts`、`src/views/vue/bridge/usePageCue.ts`
- **回归入口**：`npm run test:energy`、`npm run test:choice-space`、`npm run test:unit`

---

## 1. 从常驻 rAF 到按需唤醒

一行字显示完毕后，即使 Canvas 判断画面未变，常驻 `requestAnimationFrame` 仍可在 60–120 Hz 屏幕上每秒唤醒主线程 60–120 次。排查时要把**申请回调、推进会话、写入画布**分开计数。只看到绘制次数归零，还可能有空转。

`src/engine/app/playController.ts` 通过 `nextFrameMs` 告诉宿主下一次需要工作的时间。`lifecycle.ts` 每次执行 `tick()` 后重新决定是否续约。

| 返回值 / 条件 | 调度行为 | 容易漏掉的边界 |
| --- | --- | --- |
| 0 | 舞台或窗口底板还在动，继续申请 rAF | Vue 刷新后才挂载的新底板，需在微任务里重新检查 |
| 有限正值 | 清呈现截止点，以一次 `setTimeout(wake, delay)` 等待 | Auto 计时期间收到音频状态变化要重算，不能丢掉已经等过的时间 |
| `Infinity` | 静止读字不再排下一帧 | 输入、会话订阅或媒体事件唤醒。普通恢复调用 `resumeClock()`，不把阅读耗时算进下一句 |
| 弹窗覆盖、隐藏、页面停放 | 取消未执行的 rAF，清定时器 | `coverage.ts` 追踪覆盖状态，恢复时先看是否仍有其他遮挡 |

### 高刷屏只呈现到 60 Hz

`src/engine/render/cadence.ts` 的 `nextPresentation()` 用 `1000 / 60` ms 累加截止点，提前超过 0.5 ms 就跳过这次呈现。144 Hz 不能简单取每三次刷新画一次，否则只剩 48 Hz。卡顿跨过一整个周期后从当前时刻重排，丢弃错过的画面。

`tests/byog/native.test.ts` 分别输入 60、120、144、240 Hz 的 5 秒时间戳，每组恰好 **300 次呈现**，与理想采样点偏差小于一次显示刷新。活动期 rAF 回调仍可跟随屏幕刷新，封顶的是 `play.frame()`。

## 2. Chromium 静止实测

`tools/test_energy_idle.mjs` 在页面脚本执行前包装 rAF、`navigator.getGamepads()` 和舞台 Canvas 的 `drawImage`、`putImageData`、`clearRect`、`fillRect`。先确认启动期三类计数都非零，再稳定 300 ms 取差值。采样期间不用 Playwright 的逐帧条件轮询。

场景 `2003`，视口 1280×720，保留动画偏好，无受支持手柄连接。以下是 `npm run test:energy` 的一轮实测。

| 采样窗口 | 时长 | rAF 回调 | 舞台 Canvas 写入 | 手柄轮询 |
| --- | ---: | ---: | ---: | ---: |
| 静止 ADV，正文已揭示 | 3,000 ms | 0 | 0 | 0 |
| 打开弹窗 | 1,000 ms | 0 | 0 | 0 |
| 关闭弹窗后重新静止 | 500 ms | 0 | 0 | 0 |
| 模拟后台隐藏 | 1,000 ms | 0 | 0 | 0 |
| 自动阅读倒计时 | 400 ms | 0 | 0 | 0 |

**0 Hz rAF / 0 次舞台写入 / 0 次手柄轮询**。测试还用 Space 将索引 15 推至 18，再用鼠标从 18 推至 21，最后验证 Auto 到期推进。后台测试主动覆盖 `document.hidden` 并发送 `visibilitychange`，让浏览器仍有机会执行回调，防止后台限速掩盖泄漏。

这些是回调计数，不能换算成整机瓦数。连接受支持的手柄后，`src/platforms/web/input/controller.ts` 会在前台有焦点时继续采样。无设备时只在连接、恢复焦点等事件上探测，最后一个采样器退出就停轮询。

## 3. 两个不该拖住舞台的独立时钟

### 3.1 usePageCue 的低频步进与零回流取点

桌面正文揭示完毕后，翻页光标由 `usePageCue.ts` 单独用 **44 ms** 定时器步进。按真实经过时间推进 `VmClock`，不依赖主舞台刷新。静置 **30 s** 后停止续约。减少动态效果、窗口覆盖或选项出现时退出。

`place()` 取末行 `getClientRects()`、面板矩形与字号，缓存原点、比例和可用尺寸。放大 ADV 改用正文右侧留白。步进只读缓存，按图集热点更新背景位置、透明度和 transform，不逐格强制同步读取布局。滚动、尺寸、布局模式或揭示状态变化时重新测量。若光标只在旋转后偏移，先查缓存失效。

### 3.2 AudioContext 空闲挂起

`src/platforms/web/audio/audio.ts` 同时检查活动通道与淡出集合。两者都空才启动 **1,000 ms** 宽限，到期再核上下文身份、状态与通道，调用 `suspend()`。新播放取消计时并恢复上下文。若挂起请求晚于恢复请求完成，回调再检查一次并补 `resume()`。

测试先验隐藏时 `suspended`、恢复时 `running`，再执行 `stopAll()` 等待空闲挂起，重播人声验证 `voice0` 已排程。静止读字时若 BGM 仍在播放，音频设备应继续运行。

## 4. 开源 BYOG 发布收口

| 审计项 | 复核方法与结论 |
| --- | --- |
| 空包启动 | `src/views/vue/App.vue` 在 `missingManifest` 时展示 `SetupScreen.vue`。实测无素材预览出现 **Bring Your Own Game**，导入后可发送 `retryBoot`。 |
| 素材边界 | `.gitignore` 隔离 `work/`、`asset-pack/`、`dist-pack/`、`dist/`。原盘、母版、取证日志、截图、可玩包均留在本地。忽略规则不能移除已跟踪文件。 |
| 历史截图 | 工作树移除 `docs/screenshots/` 下 8 张 WebP，覆盖标题、台词、选择、旅程、画廊、存读档、设定和操作页。同步撤下 README 图片引用。这一步只清理当前发布树，既往提交仍含这些文件。 |
| 隐私 | 公开复盘保留仓库相对路径、符号、地址与统计值。检查文档正文、链接和命令输出，避免引入机器标识、绝对路径及外部私有服务配置。 |
| 许可 | [`LICENSE`](../../LICENSE) 标识为 `LicenseRef-MITNC-1.0`，再分发需保留声明并遵守第 2 节限制。游戏、补丁不随引擎授权。音频依赖另查 [第三方声明](../../public/third-party-audio.txt)。 |

### 零素材干净检出验证

当前改动尚未提交，直接克隆 HEAD 会漏掉导入器和引导页。验证时在空目录重建拟发布文件集，包含新增源码、排除已删除和忽略的文件，复用已安装依赖。全新检出则先执行 `npm ci`。

```sh
npm run check
npm run test:unit
npm run build
npm run test:oracle
npm run test:oracle:render
```

无素材副本中 **7 个测试文件 / 53 项通过**，外壳构建成功，两条原生验证命令均明确输出 SKIP。SKIP 只说明缺少输入时正确退出。补齐私有素材后再按 [02](02-byog-asset-pipeline-and-dual-locale.md) 校验资源，按 [03](03-unicorn-vm-audio-and-dual-clock-oracle.md) 和 [04](04-d3d9-render-oracle-and-visual-parity.md) 复核逻辑与画面。
