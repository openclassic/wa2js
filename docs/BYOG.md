# 本地导入与便携开发

请只使用合法持有的 PC 版。游戏、补丁和生成的资产都留在本地。准备 Node.js 24.11+、npm 和完整版 FFmpeg，先执行 `npm ci`。

| 阶段 | 统一名称 | 位置 | 操作 |
| --- | --- | --- | --- |
| Stage 1 | 原版游戏源 / BYOG Source | 外部安装目录或 `work/source/` | 保持根目录与 IC 的结构 |
| Stage 2 | 无损母带 / Lossless Master | `work/master/` | `npm run assets:extract` 解包，保留原始媒体和原生脚本 |
| Stage 3 | 优化资产包 / Optimized Asset Pack | `asset-pack/` | `npm run assets:optimize` 按档位转码，开发、预览和测试直接读取 |
| Stage 4 | 发布分块包 / Static Dist Pack | `dist-pack/<profile>/` | `npm run pack` 构建前端、分块并复制 HLS，零转码 |

## 从安装目录开始

```sh
npm run setup -- --source "/path/to/WhiteAlbum2" --profile balanced
npm run dev
```

也可以把游戏放到 `work/source/` 或其 `WhiteAlbum2/` 子目录，执行 `npm run setup`。setup 依次调用下面三步，不启动原版程序。

```sh
npm run assets:extract -- --source work/source --lang zh
npm run assets:optimize -- --profile balanced
npm run assets:verify
```

**无损母带**保存 BMP、TGA、WAV、Vorbis、WMV3、脚本、媒体目录和完整的 `oracle/`。提取阶段不需要 FFmpeg。更改编码参数时直接从优化步骤重跑。优化使用 WMV3、WMA、H.264 解码和 libx264、AAC、libopus、libwebp、libsvtav1 编码，可以用环境变量 `FFMPEG` 指定程序。中间文件缓存在 `work/media-cache/`，按源内容与编码参数复用的成品缓存在 `.cache/transcode-cache/`。

**优化资产包**每次只保留一个档位。默认 `balanced`，另有 `compact`、`high-quality` 和 `lossless`。[档位与分块约定](PACKAGING_AND_INTEGRATION.md)列出了具体差别。切换后重启开发服务器。包内目录如下。

- `data/` 存放 manifest、场景和已安装的各语言文本。运行时根据 manifest 解析实际媒体路径。
- `assets/` 存放图像、音频和影片。开发、预览、发布共用这些字节。
- `manual/` 包含中文手册的 13 篇正文、目录、索引及配图。提取时优先读取 `补丁/白色相簿2中文手册.chm`，也可自动查找源目录下改名的同版 CHM。缺少 CHM 时生成简短操作提示。
- `inventory.json` 记录上述三个目录的 SHA-256。校验还检查场景分支、各语言 token、画面与音频引用、HLS 播放列表及分片。
- `oracle/` 保留日文根库与 IC 原生脚本、指令清单、对应的成员哈希及提取时存在的原版程序。仅供本地校验和对拍，HTTP 服务和发布分块包均排除它。

## 便携开发模式

只需私下复制完整的 `asset-pack/` 到新检出目录。执行 `npm ci` 后即可运行 `npm run assets:verify`、`npm run dev`、`npm run preview`、`npm test`、`npm run pack`。无需备份 `work/master/` 或 `dist-pack/`，也不需要原版游戏源、缓存或 FFmpeg。浏览器存档单独导出。完整剧情测试需要简中库。预览前 npm 自动构建前端，单独运行 `npm run build` 只生成 `dist/` 外壳。

## 双语与原生记录

Omit the language to select Chinese when ck-gal.pak is installed. Use `--lang ja` for script.pak with fnt.pak. Both languages are emitted when installed. The flag selects the default. A Japanese-only installation produces just the Japanese bank. The importer requires identical BNR bytes and equal token counts for each shared scene. The UI and full regression suite assume Chinese. The IC package provides the IC membership list and independent native records. The combined root package supplies the playable IC and CC scripts.

Japanese uses Windows Shift-JIS. Chinese v2.00 uses ck-gal.pak with fon.pak. The installed executable names these at file offsets 0xA1B60 and 0xA1BC0. The 14pt sheet has 80 columns of 24-pixel cells. The existing Unicode transcription in `tools/chinese.txt` begins at cell 748. The historical font index assigns codes 889F through 9BD6 in 189-slot rows, including trail 7F and skipping 9873 through 989E. The importer checks the Chinese sheet digest and rejects unknown cells. The installer is unnecessary.

The manifest records the default under `lang` and maps language codes to text directories under `locales`. The default stays at `data/scripts/root/<id>.txt`. The second language lives at `data/locales/<lang>/<id>.txt`. Both have per-file integrity digests. The languages share a single scenario, token indices and media. With both banks present, Settings → 语言 / Language switches dialogue, history and choices in place. Save positions use the shared scenario indices.

Runtime scenario indices still address the projected story stream, with parallel visual and audio cues. Five non-story scripts retain their existing end stubs. Use `oracle/<scope>/<archive>/` for original bytes, declaration tables, labels, statement offsets, signed words, function IDs, wait bits and call offsets. In 2001 the function tags at 0x1554, 0x1570, 0x1598 and 0x15B4 are SetMessageE, EndMessage, WR and WaitTimer respectively. Raw operands retain the 37000 deadline and original mixer values. See the [native oracle](../tools/oracle/README.md) for the scope of differential testing.

Use `npm run test:unit` and `npm run check` without a game installation. Run `npm test` with a complete Chinese pack.

## 画面取证

`work/master/oracle/<scope>/<bank>/` 保存原始 BMP、TGA、AMP、ANI 和 PSH，范围包括 root 与 IC 的 grp、bak、char 和 loose。以 f0040 为例，RGB 是封面，第四通道另有规则遮罩用途。优化时先对无损母带做完整校验，再生成两种用途的图像。便携包校验会逐字复核所带脚本的 BNR、标签、偏移、函数声明和等待位。完整 Wine32 画面对拍还需要原版游戏源、无损母带与本地工具，详见[原生验证](../tools/oracle/README.md)。
