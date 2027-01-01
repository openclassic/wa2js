# 02 — 原盘逆向、四阶段 BYOG 与中日双语

- **对应里程碑**：发布分块包 `3398053`、分块 `7455961`、本地提取与双语工作树
- **核心代码**：`tools/byog/`、`tools/extract_assets.ts`、`tools/optimize_assets.ts`、`tools/verify_assets.ts`
- **发布分块包规范**：[`docs/PACKAGING_AND_INTEGRATION.md`](../PACKAGING_AND_INTEGRATION.md)

---

## 1. 先认文件头，再数档案

带中文 v2.00 补丁的 PC 样本，根目录和 IC 合计 **49 个 `.pak`**。按扩展名统一解压会把电影头当成目录。先读前 4 字节，再决定是否进入 `archive.ts` 的 `directory()`。

| 文件头 | 数量 | 判读与边界 |
| --- | ---: | --- |
| `KCAP` | 11 | 偏移 12 读条目数，目录从 16 开始，每项 44 字节。首字段为压缩标志，偏移 36 / 40 是数据位置与长度。 |
| `LAC\0` | 6 | 偏移 4 读条目数，从 8 开始，每项 40 字节。文件名截到 NUL 后逐字节异或 `0xFF`，偏移 32 / 36 是长度与位置。 |
| `30 26 B2 75` | 32 | ASF 容器，样本均可检出 `WMV3`。直接交给电影管线，不能套前两种目录。 |

17 个成员档案都要校验目录末尾、成员连续性、文件末尾和大小写不敏感的重名。解包前拒绝路径分隔符。**49 是这份双语安装的盘点值**。纯日文样本为 47 包，不能把可选补丁列成启动条件。

## 2. 四阶段纯 TypeScript BYOG 管线

由 TypeScript 解析原盘并编排转换，媒体编码交给 FFmpeg。仓库根目录执行 `npm ci` 后，`npm run assets:setup` 串起提取、优化和校验。分步排障时保留上一步结果。

| 阶段 | 统一名称 | 位置 | 操作 |
| --- | --- | --- | --- |
| Stage 1 | 原版游戏源 / BYOG Source | 外部安装目录或 `work/source/` | 保持根目录与 IC 的结构 |
| Stage 2 | 无损母带 / Lossless Master | `work/master/` | `npm run assets:extract` 解包，保留原始媒体和原生脚本 |
| Stage 3 | 优化资产包 / Optimized Asset Pack | `asset-pack/` | `npm run assets:optimize` 按档位转码，开发、预览和测试直接读取 |
| Stage 4 | 发布分块包 / Static Dist Pack | `dist-pack/<profile>/` | `npm run pack` 构建前端、分块并复制 HLS，零转码 |

只有 Stage 3 调用 FFmpeg。`balanced`、`compact`、`high-quality` 使用 AVIF、WebP 和 Opus，`lossless` 保留 PNG 和原始音频。四档共用 fMP4 HLS 播放路径。开发、预览和发布按同一份 manifest 定位文件，切档时不改旧存档里的媒体标识。

排障时先对照 `work/master/oracle/members.json` 核原始字节，再执行 `npm run assets:verify` 核对优化资产包。便携开发模式只需备份 `asset-pack/`，无需携带无损母带、缓存或发布分块包。

中文补丁的手册由 `tools/byog/chm.ts` 和 `lzx.ts` 直接解析 ITSF v3 目录和 64 KiB LZX 重置区间。提取时将 15 个 HTML 和 8 张图片以原始字节保存到 `work/master/manual/`。优化时转为 UTF-8，修正目录页引用的 `Logo.gif` 大小写，并在非无损档用更小的 WebP 替换 JPEG，同步更新正文和背景图路径。没有 CHM 的安装仍可使用简短帮助。

## 3. 三个“能打开，内容却不对”的坑

### 3.1 LZSS 环形缓冲区必须预填空格

**现象**。长度断言全部通过，部分立绘仍损坏。逐项扫描根目录 `char.pak` 的 1,292 个成员，**1,097 个**在输出历史尚不足时就发生回引。将这段历史清零，会改写这 1,097 张立绘的解压结果。

**取证**。原生解压入口 `0x435270`，`0x435277` 压入长度 `0xFEE`，`0x43527C` 压入填充值 `0x20`。4096 字节环的起始写指针是 `4096 - 18`。在 `tools/byog/archive.ts` 中直接用已输出字节表示历史：

```ts
const slot = (pair & 255) | ((pair >> 4) & 3840);
const distance = (j - 18 - slot) & 4095 || 4096;
for (let n = ((pair >> 8) & 15) + 3; n-- > 0; j++) dst[j] = dst[j - distance] ?? 32;
```

越过开头才回退到空格。这里用 `??`，改成逻辑或会把合法的零字节也改掉。逐字节复制允许同一匹配内读到刚写入的结果。

### 3.2 TGA 第四字节与 BMP 规则图

`tools/byog/images.ts` 先用 TGA 描述符位 `0x20` 判上下方向，再将 BGR(A) 归一到自顶向下的 RGBA。32-bit `char.pak` TGA 必须保留原 Alpha，强制写 255 会把人物外的矩形一起画出来。BMP 第四字节还有规则遮罩用途，`f0040` 同时有彩色图和遮罩两种用法，按文件名去重时要保留两种语义。

### 3.3 SE.PAK 的非标准 WAV

`wav()` 接受 RIFF 长度写成整个文件长度的变体，其余按声明值加 8。由偏移 12 起逐块检查边界，按 `8 + n + (n & 1)` 跳过奇数长度的填充。分别取 `fmt ` 和 `data`，限定 PCM、16 位、单声道或双声道。直接剥掉固定 44 字节可能把附加块当音频，排查爆音先查采样起点。

## 4. 中文 v2.00 自定义字形表

日文 `script.pak` 配 `fnt.pak`，正文用 Shift-JIS。中文 `ck-gal.pak` 配 `fon.pak`。中文程序中两个档案名的**文件偏移**分别为 `0xA1B60`、`0xA1BC0`。

1. 14pt 字表每行 80 格，每格 24 px。`tools/chinese.txt` 从格号 748 开始转录，去换行后 3,603 字。提取前核对字表摘要。
2. `tools/byog/native.ts` 的 `decodeText()` 对 ASCII 直通，双字节码低于 `0x889F` 时走日文解码。自定义区每行 **189** 槽，含尾字节 `0x7F`。略去 `0x9873..0x989E` 后，从 `0x989F` 起索引减 44。未知格立即报错，不能用替换字符掩盖。
3. 中文默认包执行 `node tools/test_chinese.mjs`。187 份脚本中 182 份有台词，实测 **71,135 行 / 1,695,650 个正文字符 / 45,788 个说话人引用 / 65 个选项 / 0 缺字**。测试单独识别两处有意保留的假名，避免误清洗。

## 5. 两份文本，一份场景流

直接比较 `work/master/oracle/root/script/` 与 `work/master/oracle/root/ck-gal/` 的同名 `.bnr`，**187 / 187 字节一致**。`tools/byog/scripts.ts` 还核脚本集合和每场 token 数。只比文件数无法排除某行错位。IC 独立保留 31 份原生脚本供取证，实际播放取合并后的根库。

| 条件 | 运行时行为 |
| --- | --- |
| 两库齐全 | 默认 `zh`，`npm run assets:setup -- --lang ja` 可改默认。默认文本放 `data/scripts/root/<id>.txt`，第二库放 `data/locales/<lang>/<id>.txt`，各有完整性摘要。 |
| 仅日文 | `lang = ja`，`locales` 只登记 `ja → scripts/root`。不请求中文文件。 |
| 局内切换 | 设定 → 语言 / Language 更换文本库。`src/engine/data/sceneLibrary.ts` 的 `sceneTextPath()` 拒绝未安装的备选语言。台词、历史和选项重取文本，保留场景位置与音频。用 `node tools/oracle/browser.mjs --locale` 检查跨场景快速读档。 |

**零冗余限定在播放数据**。发布分块包不重复编译 BNR、场景和媒体，无损母带的取证区保留两份原字节。`src/engine/persistence/saveValidation.ts` 允许历史跨语言，按行在同一个 bank 内完整匹配，主库失败再读备选库。译文段数变少时即使显示位置已夹紧，旧回退游标仍须在至少一个已安装库中有效。

回归见 `tests/byog/locale-save.test.ts`。先验证日文选项、说话人、正文和小说偏移一起往返，再用 `5000:49` 从中文切到日文，核对最后一条历史与当前段落。
