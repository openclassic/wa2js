# wa2js · 又到了白色相簿的季节

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-blue.svg)](LICENSE)

冬天，天台，隔着一扇门听见的歌声。你还记得第一次推开那扇门时，雪菜是什么表情吗？

**wa2js 让你在浏览器里重温 PC 版《WHITE ALBUM 2》。** 从 IC 的学园祭一路读到 CC、Coda，或者戴上耳机，钻进音乐室听一晚上。电脑上用键鼠，窝在沙发里换手柄，手机上直接点。

![冬日飘雪的标题画面，街道尽头是 WHITE ALBUM 2 标志](docs/screenshots/01-title.webp)

[安装开读](#安装开读) · [四阶段资产流水线](#四阶段资产流水线) · [便携开发模式](#便携开发模式) · [开发日志](docs/devlog/README.md)

> **BYOG（Bring Your Own Game）** 请自备合法持有的 PC 版游戏。仓库提供引擎、工具、文档和界面截图，不提供可玩素材或汉化补丁。原作及素材权利归 Leaf / AQUAPLUS 与相关权利人所有。请将原版文件、提取结果、对拍资料和可玩包保留在个人设备上，勿上传或分发。

## 这次，空格按快了也不会替你选路线

![黄昏天台上的雪菜与 PC 版 ADV 雪花对话框](docs/screenshots/02-dialogue.webp)

**读剧情，留住 PC 版的味道。** 雪花边框、姓名栏、翻页光标，连日历换页和五款 `CATCH` 过场封面都回来了。仔细看一眼画面是从哪儿亮起来的，那道擦过天空的边缘用的是原版规则遮罩。

**有一句特别在意？** 装好日文原版和简中 v2.00 补丁，局内打开「系统设置 → 语言 / Language」，就能 **简体中文 ↔ 日本語 实时热切换**。眼前这句话、履历和选项一起换，进度还在原地。听完声优的停顿，随手切回去看看原文。

![冬日毛玻璃系统设置，可预览字号、行距和对话框透明度](docs/screenshots/04-settings.webp)

**放心连按，分岔口会等你。** 空格翻页，哪怕长按到选项弹出来也不会确认。手柄确认键连拍同样有保护，先按方向键选中，再按确认。键盘用方向键和 Enter，鼠标和触屏直接点。Esc 打开菜单，F1 看操作说明。

![CC 教室里的二选一，选项刚弹出时可以先松开翻页键](docs/screenshots/03-choice.webp)

**只想再看某一幕？** 场景回放给 182 节剧情做了防剧透处理。回想里还能翻 CG 鉴赏室、听原声音乐室。存档留在当前浏览器，清站点数据或换设备前记得从读档页导出进度。

![回想里的 IC 篇 CG 鉴赏室，按篇章浏览已收集画面](docs/screenshots/05-gallery.webp)

## 为了一拍，去问原版程序

- **CC 开场的两句声音，不能撞在一起。** 在 `2001` 里逐条核对原版播放与淡出时机，处理相邻语音的交接。帧等待和毫秒计时各走自己的钟。[声音与双时钟](docs/devlog/03-unicorn-vm-audio-and-dual-clock-oracle.md)
- **让 `WA2.exe` 当裁判。** 用 Unicorn 跑原版 x86-32 机器码，拿脚本运算、控制流、音量和调度等 **49,563 组**状态与向量逐项对拍，**0 差异**。画面另算，Wine32 读回 D3D9 后台缓冲，拿 **39 组**对应画面逐像素量误差。前一个数字只覆盖所测逻辑，画面允许有量化、字体和渲染差异。[画面对拍记录](docs/devlog/04-d3d9-render-oracle-and-visual-parity.md)
- **停下来发呆，舞台也歇会儿。** 静态台词显示完毕、没有演出时，主循环能降到 **0 Hz**。实测静置窗口里逐帧回调、舞台重绘和手柄轮询都是零。翻页光标最多再走 30 秒，正在放的歌照唱。这里的零指调度次数，整机仍会耗电。

## 安装开读

准备 Node.js 24.11+、npm 和完整版 FFmpeg（WMV3、WMA、H.264、AAC、libx264、libopus、libwebp、libsvtav1）。保留安装目录和 `IC/` 的原有结构。只有日文版也能玩，双语切换需要两套脚本。

```sh
git clone https://github.com/openclassic/wa2js.git
cd wa2js
npm ci
npm run setup -- --source "/path/to/WhiteAlbum2"
npm run dev
```

打开终端打印的网址。游戏已放进 `work/source/` 或 `work/source/WhiteAlbum2/` 时，直接运行 `npm run setup` 即可。双语默认简中，想先读日文就给 setup 加上 `--lang ja`。首次转码耗时较长，已有优化资产包可直接跳到[便携开发模式](#便携开发模式)。

## 四阶段资产流水线

```mermaid
flowchart TD
  A["Stage 1 · 原版游戏源 / BYOG Source<br/>外部安装目录或 work/source/"]
  B["Stage 2 · 无损母带 / Lossless Master<br/>work/master/"]
  C["Stage 3 · 优化资产包 / Optimized Asset Pack<br/>asset-pack/"]
  D["Stage 4 · 发布分块包 / Static Dist Pack<br/>dist-pack/&lt;profile&gt;/"]
  E["dev · preview · test<br/>共用同一套媒体"]
  A -->|npm run assets:extract| B
  B -->|npm run assets:optimize| C
  C --> E
  C -->|npm run pack| D
```

### 四阶段统一命名对照表

| 阶段 | 统一名称 | 位置 | 里面有什么 |
| --- | --- | --- | --- |
| Stage 1 | 原版游戏源 / BYOG Source | 外部安装目录或 `work/source/` | PC 版游戏、IC、可选简中补丁 |
| Stage 2 | 无损母带 / Lossless Master | `work/master/` | 原始 BMP、TGA、WAV、Vorbis、WMV3、原生脚本与完整取证资料 |
| Stage 3 | 优化资产包 / Optimized Asset Pack | `asset-pack/` | 可直接播放的媒体、脚本、帮助页、校验表和隔离的 `oracle/` |
| Stage 4 | 发布分块包 / Static Dist Pack | `dist-pack/<profile>/` | 前端、内容寻址分块、HLS、索引与 Service Worker |

分步跑时，**只在 Stage 3 转码**。默认 `balanced` 用 AVIF / WebP、20k 单声道人声、96k 立体声 BGM、分档 Opus 音效和 SVT-AV1 fMP4 HLS 影片。还可选 `compact`、`high-quality` 或 `lossless`。后者保留 PNG 和原始音频，影片仍用 AV1 HLS。

```sh
npm run assets:extract -- --source "/path/to/WhiteAlbum2"
npm run assets:optimize -- --profile balanced
npm run assets:verify
npm run pack
```

`npm run pack` 按当前档位构建网页、分块并复制影片。只把 `dist-pack/balanced/` 放到自己的 HTTPS 或 localhost 静态服务器，支持根目录及带尾斜杠的子目录。不要直接公开 `asset-pack/`。

## 便携开发模式

**换机器只需私下备份整个 `asset-pack/`。** 这份双语 balanced 包约 1.38 GiB。无需备份 `work/master/`、缓存或 `dist-pack/`。另行导出游玩存档，它们不在资产包里。

在新克隆的仓库根目录放回 `asset-pack/`，执行 `npm ci`。下面的命令任选，无需原版游戏源、无损母带或 FFmpeg。

```sh
npm run assets:verify
npm run dev
npm run preview
npm test
npm run pack
```

完整剧情回归使用简中文本。换编码档位需要无损母带，原生对拍另需本地工具。想看引擎怎么拆、怎么测，翻翻[开发日志与排障手册](docs/devlog/README.md)、[导入细节](docs/BYOG.md)、[发布与宿主接入](docs/PACKAGING_AND_INTEGRATION.md)和[原生对拍指南](tools/oracle/README.md)。

引擎采用 [MITNC-1.0](LICENSE)，游戏及补丁不在授权范围内。另见[音频依赖声明](public/third-party-audio.txt)。
