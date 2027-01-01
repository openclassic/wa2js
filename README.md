# wa2js

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-blue.svg)](LICENSE)

`wa2js` 是面向 PC 版《WHITE ALBUM 2》的可移植 TypeScript 视觉小说引擎，支持 Introductory Chapter（IC）、Closing Chapter（CC）和 Coda。Web 端采用 Vue 3、Canvas 和 Web Audio，支持桌面与移动浏览器、键鼠、触控和手柄。

> **法律与 BYOG（Bring Your Own Game）声明**
>
> 运行前需自行准备合法持有的 PC 版游戏文件。仓库提供引擎源码、工具、文档和界面截图，不提供游戏资源或汉化补丁。游戏及素材权利归 Leaf / AQUAPLUS 与相关权利人所有。原版文件、提取结果、对拍资料和可玩包仅供个人本地使用，请勿上传或分发。

[界面预览](#界面预览) · [核心特性](#核心特性与原版还原) · [快速开始](#快速开始byog) · [资产流水线](#四阶段资产流水线) · [便携开发](#便携开发模式) · [架构与测试](#架构测试与文档索引) · [开发日志](docs/devlog/README.md)

## 界面预览

**01 · 标题菜单**　冬季街景、动态飘雪与主菜单入口。

![标题菜单](docs/screenshots/01-title.webp)

**02 · ADV 对话**　PC 版雪花边框、姓名栏与翻页光标。

![ADV 对话窗口](docs/screenshots/02-dialogue.webp)

**03 · 剧情选项**　CC 篇分支选择界面。

![剧情分支选项](docs/screenshots/03-choice.webp)

**04 · 系统设置**　字号、行距与对话框透明度预览。

![系统设置](docs/screenshots/04-settings.webp)

**05 · CG 鉴赏**　按篇章浏览已解锁的事件画面。

![IC 篇 CG 鉴赏室](docs/screenshots/05-gallery.webp)

## 核心特性与原版还原

- **原版二进制差分验证（Binary Oracle）**
  - 使用 Unicorn 执行 `WA2.exe` 的 x86-32 机器码，核对脚本运算、控制流、音量与调度。已测 **49,563 项状态与向量，0 差异**。
  - 通过 Wine32 回读 D3D9 后台缓冲，对 **39 对原版与浏览器画面**逐像素计算误差。画面对拍独立记录量化、字体与渲染差异。
- **画面与演出**　还原 5 组 `CATCH` 过场、4 套 PSH 规则遮罩、日历换页和天气效果。28×28 翻页光标根据行内停顿和正常句末分别使用 `page_01`、`page_02` 图集。
- **三总线音频与双时钟**　分别控制语音、BGM 和音效的播放与淡出。`Wait` / `Wait2` 按 VM 更新次数推进，`StartTimer` / `WaitTimer` 按毫秒截止时间调度。演唱会歌词与伴奏时钟同步。
- **简体中文 ↔ 日本語 实时切换**　同时导入日文原版和简中 v2.00 补丁后，可在「系统设置 → 语言 / Language」切换当前台词、履历和选项，保留剧情进度。
- **界面与回想**　冬日毛玻璃菜单搭配 PC 版 ADV 对话框。支持 CG 鉴赏、音乐室和 182 节带防剧透保护的场景回放。导入中文 CHM 后，标题菜单「手册」提供全部 13 篇正文及配图，包括 8 篇小说与广播剧文本。
- **按需调度**　活动舞台最高呈现 60 Hz。静态阅读时主循环可降至 **0 Hz**，停止逐帧回调、舞台重绘与手柄轮询。翻页光标独立计时，静置 30 秒后停止，正在播放的音频可继续运行。
- **选项防误触**　`Space` 仅推进文本。选项出现时，连续按手柄确认键不会直接选中分支。使用方向键或十字键定位后按 `Enter` 或手柄确认键，也可直接点击或触控选择。
- **可移植架构（Portable Clean MVVM）**　引擎核心仅依赖 ES2022，通过端口接入平台服务。Vue 组件订阅视图模型，核心逻辑支持无 DOM 编译和无头回归测试。

## 快速开始（BYOG）

- **运行环境**　Node.js 24.11+、npm。首次从游戏源生成优化资产包需安装 FFmpeg，支持 WMV3、WMA、H.264 解码及 libx264、AAC、libopus、libwebp、libsvtav1 编码。
- **游戏文件**　保留安装根目录及 `IC/` 的原始结构。支持纯日文安装，简中脚本和中文手册均为可选项。

```sh
git clone https://github.com/openclassic/wa2js.git
cd wa2js
npm ci
npm run setup -- --source "/path/to/WhiteAlbum2"
npm run dev
```

`npm run setup` 依次执行提取、优化和校验。游戏位于 `work/source/` 或 `work/source/WhiteAlbum2/` 时可省略 `--source`。双语安装默认使用简体中文，可通过 `--lang ja` 指定日文。开发服务器地址以终端输出为准。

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

| 阶段 | 统一名称 | 位置 | 内容 |
| --- | --- | --- | --- |
| Stage 1 | 原版游戏源 / BYOG Source | 外部安装目录或 `work/source/` | PC 版游戏、IC、可选简中补丁与 CHM |
| Stage 2 | 无损母带 / Lossless Master | `work/master/` | 原始媒体、原生脚本、手册原始文件与完整对拍资料 |
| Stage 3 | 优化资产包 / Optimized Asset Pack | `asset-pack/` | 运行时媒体、脚本、UTF-8 手册、SHA-256 清单与隔离的 `oracle/` |
| Stage 4 | 发布分块包 / Static Dist Pack | `dist-pack/<profile>/` | Web 前端、内容寻址分块、HLS、索引与 Service Worker |

```sh
npm run assets:extract -- --source "/path/to/WhiteAlbum2"
npm run assets:optimize -- --profile balanced
npm run assets:verify
npm run pack
```

- **提取**　TypeScript 直接解析游戏档案和 CHM（ITSF / LZX）。缺少 CHM 时，优化阶段生成简短操作说明。
- **转码**　仅 Stage 3 调用 FFmpeg。默认 `balanced` 使用 AVIF / WebP、Opus 和 AV1 fMP4 HLS。可选 `compact`、`high-quality`、`lossless`。无损档保留 PNG 与原始音频，影片仍使用 AV1 HLS。
- **部署**　`npm run pack` 复用当前档位的媒体。仅将 `dist-pack/<profile>/` 部署到个人 HTTPS 或 localhost 静态服务器，支持根目录及带尾斜杠的子路径（如 `/g/wa2/`）。请勿公开 `asset-pack/`。

## 便携开发模式

将完整的 `asset-pack/` 私下复制到新检出的仓库根目录，执行 `npm ci` 和 `npm run assets:verify`。开发、预览、测试与打包当前档位无需原版游戏源、无损母带、转码缓存或 FFmpeg。

| 操作 | 命令或要求 |
| --- | --- |
| 本地开发与构建预览 | `npm run dev` 或 `npm run preview` |
| 回归测试与打包 | `npm test`、`npm run pack`。完整剧情回归需要简中文本 |
| 切换编码档位 | 保留 `work/master/`，安装 FFmpeg 后重新执行 `npm run assets:optimize` |
| 迁移存档 | 存档保存在浏览器中，需从读档页单独导出和导入 |

## 架构、测试与文档索引

| 目录 | 职责 |
| --- | --- |
| [`src/engine/`](src/engine/) | 剧情执行、会话编排、视图模型与绘制计划 |
| [`src/platforms/web/`](src/platforms/web/) | 浏览器输入、存储、时钟、音频与 Canvas 渲染 |
| [`src/views/vue/`](src/views/vue/) | Vue 组件、布局、焦点管理与无障碍交互 |

| 验证命令 | 覆盖范围 |
| --- | --- |
| `npm run check` | 架构边界、类型、格式与静态检查 |
| `npm run test:unit` | BYOG 格式与提取测试。具备本地中文手册和 7-Zip 时逐字节核对 CHM 提取结果 |
| `npm test` | 无头会话、剧情、演出、音频、存档与输入回归 |
| `npm run test:oracle` / `npm run test:oracle:render` | 原生逻辑与画面差分验证，需额外配置本地工具 |
| `node tools/test_manual.ts` | Chromium 检查中文手册全部页面。需先构建 `balanced` 发布包并运行 `npm run dev -- --port 4174` |

[本地导入](docs/BYOG.md) · [发布与宿主接入](docs/PACKAGING_AND_INTEGRATION.md) · [原生对拍指南](tools/oracle/README.md) · [开发日志与排障](docs/devlog/README.md)

## 许可证

引擎采用 [MITNC-1.0](LICENSE) 许可证，授权范围不含游戏及汉化补丁。第三方音频组件见[依赖声明](public/third-party-audio.txt)。
