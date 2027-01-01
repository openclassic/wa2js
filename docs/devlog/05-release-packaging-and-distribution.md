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

## 4. 同一套媒体，从本地读到发布

旧流程在发布时才换编码。这样开发时能打开的图，发布后可能换了透明通道；开发时能解的语音，也没走过发布时的 Opus 解码器。现在在 Stage 3 就决定文件格式，Stage 4 不再调用 FFmpeg。

| 阶段 | 统一名称 | 位置 | 操作 |
| --- | --- | --- | --- |
| Stage 1 | 原版游戏源 / BYOG Source | 外部安装目录或 `work/source/` | 保持根目录与 IC 的结构 |
| Stage 2 | 无损母带 / Lossless Master | `work/master/` | `npm run assets:extract` 解包，保留原始媒体和原生脚本 |
| Stage 3 | 优化资产包 / Optimized Asset Pack | `asset-pack/` | `npm run assets:optimize` 按档位转码，开发、预览和测试直接读取 |
| Stage 4 | 发布分块包 / Static Dist Pack | `dist-pack/<profile>/` | `npm run pack` 构建前端、分块并复制 HLS，零转码 |

### 打包为什么能快

`npm run assets:optimize -- --profile balanced` 按源内容和编码参数命中缓存。双语样本中 48,899 个不同编码任务全部复用，其中含 16 部影片。成品包含 46,759 个 Opus 文件、1,001 张 AVIF 和 1,447 张 WebP。影片单独保存为播放列表、初始化段和 595 个媒体分片。

`npm run pack` 同时构建前端和分块。开场资源单列，剧本与手册单列，其他媒体按类别与路径排序。每块写完即释放内存，文件名取内容摘要。这样修改台词不会使未改动的音频块失效。影片原样复制，播放器可按需请求。宿主接管 Service Worker 时使用 `npm run pack -- --external-sw`。

### 发布前怎么测

1. 在新检出目录只放回完整 `asset-pack/` 并执行 `npm ci`。便携开发模式无需原版游戏源、无损母带或 FFmpeg。运行 `npm run assets:verify`、`npm test` 和 `npm run pack`。
2. 用 `npm run test:byog-smoke` 检查预览的标题、IC 与 CC 开场、双语 token、媒体 MIME、Range 与隔离路径。先用 `npm run build` 更新外壳。空包启动应显示 BYOG 引导。
3. 用 `node tools/test_dist_pack_e2e.ts dist-pack/balanced` 检查根目录和 `/g/wa2/`。宿主可能将样式表移到 `Build/`，因此 CSS 从上一级回到 `assets/bgs/`。确认分块严格小于 20 MiB，索引不含影片和 `oracle/`。
4. 只保留文档所需的界面截图。原版程序、游戏文件、取证记录、缓存和生成的可玩包均不提交。引擎许可见 [MITNC-1.0](../../LICENSE)，音频依赖另见[第三方声明](../../public/third-party-audio.txt)。

更多细节见[双语提取](02-byog-asset-pipeline-and-dual-locale.md)和[发布与宿主接入](../PACKAGING_AND_INTEGRATION.md)。
