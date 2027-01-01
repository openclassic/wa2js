# 四阶段资产流水线与宿主接入

| 阶段 | 统一名称 | 位置 | 操作 |
| --- | --- | --- | --- |
| Stage 1 | 原版游戏源 / BYOG Source | 外部安装目录或 `work/source/` | 保持根目录与 IC 的结构 |
| Stage 2 | 无损母带 / Lossless Master | `work/master/` | `npm run assets:extract` 解包，保留原始媒体和原生脚本 |
| Stage 3 | 优化资产包 / Optimized Asset Pack | `asset-pack/` | `npm run assets:optimize` 按档位转码，开发、预览和测试直接读取 |
| Stage 4 | 发布分块包 / Static Dist Pack | `dist-pack/<profile>/` | `npm run pack` 构建前端、分块并复制 HLS，零转码 |

## 1. 从优化资产包生成发布分块包

```sh
npm ci
npm run setup -- --source "/path/to/WhiteAlbum2"
npm run pack
```

便携开发模式只需带走完整 `asset-pack/`。在新检出目录执行 `npm ci`、`npm run assets:verify`、`npm run pack`。无需原版游戏源、无损母带、转码缓存或 FFmpeg。开发与预览只挂载 `assets/`、`data/` 和 `manual/`，支持 GET、HEAD 和单段 Range。原生程序与对拍数据只留在本地。不要将整个优化资产包用作站点根目录。

### 1.1 命令约定

- `npm run assets:optimize -- --profile compact` 从无损母带重新生成优化资产包。其他档位见第 2 节。
- `npm run pack` 读取 `data/manifest.json` 的 `media.profile`，默认写入对应的 `dist-pack/<profile>/`。可用 `--out` 自定义输出目录。`--profile` 只校验当前档位，不匹配即报错。
- `npm run pack -- --external-sw` 让宿主管理 Service Worker。常规构建生成 `sw-pack.js`，使用 HTTPS 或 localhost 访问，目录 URL 保留尾斜杠。
- `node tools/test_dist_pack_e2e.ts dist-pack/balanced` 在 Chromium 中验证根路径与 `/g/wa2/`。Vite 基路径为 `./`，CSS 使用 `../assets/bgs/…`，宿主把样式表移至同级 `Build/` 时仍能加载。

### 1.2 文件布局

```text
dist-pack/balanced/
├── index.html
├── assets/
│   ├── index-*.js, index-*.css, *.worker-*.js, …
│   └── movies/<stem>/{index.m3u8,init.mp4,seg_*.m4s}
├── chunks/<16 hex digits>.bin
├── pack-index.json
├── build-report.json
└── sw-pack.js
```

打包器按 `inventory.json` 读取白名单目录，拒绝越界路径、符号链接和 `oracle/`。媒体按实际扩展名索引。分块以 SHA-256 前 16 位十六进制命名，每块严格小于 20 MiB。HLS 直接复制，不进入分块。构建报告的 `chunks[].group` 供宿主划分预取层级。

### 1.3 Chunk groups

Use `build-report.json` for the current counts, sizes and group of each file in `chunks/`. The packer never mixes groups. It deduplicates identical entries within each group.

| Group | Contents | Packing rule |
| --- | --- | --- |
| `boot` | Title and dialogue art, opening backgrounds, sprites and audio cues for IC 1001–1002 | Target the smaller of 4 MiB and the profile chunk size. Start a fresh chunk before audio so title art can load separately. |
| `media` | Remaining artwork and audio | Use the profile target (20 MiB by default). The title and first IC line need no bulk media chunk. |
| `volatile` | Scripts, scenarios, manifest and manual | Gzip eligible entries. Text edits leave unchanged media cached. |

### 1.4 `pack-index.json` Schema

```ts
type PackEncoding = 0 | 1; // omitted or 0 = raw/identity, 1 = gzip (level 6)

type PackFileTuple =
  | [chunkIdx: number, offset: number, length: number, mimeIdx: number]
  | [chunkIdx: number, offset: number, length: number, mimeIdx: number, enc: 1];

interface PackIndex {
  version: 1;
  profile: string;
  chunkSizeMiB?: number;
  chunks: string[];                       // e.g. ["chunks/a1b2c3d4e5f60718.bin", ...]
  chunkSizes: number[];                   // Exact byte length of each chunk for truncation checks
  mimes: string[];                        // Deduplicated Content-Type table
  files: Record<string, PackFileTuple>;   // Canonical relative path -> tuple
}
```

#### Path Normalization & Request Serving Semantics
1. **Canonical path lookup**: Record whether the query contains `wa2-retry` before normalization. Strip the mount scope prefix, query string (`?...`, e.g. `?wa2-retry=1`), and fragment (`#...`), then `decodeURIComponent(rel)` (required for non-ASCII paths such as `assets/bgs/root/雨640x360.webp`). Reference implementation: `normalizePackPath` in `src/platforms/web/assets/packReader.ts`.
2. **Raw entries (`enc` omitted or `0`)**:
   - Support `GET`, `HEAD`, and RFC 9110 single `Range: bytes=start-end` (`206 Partial Content` with `Content-Range`, `Accept-Ranges: bytes`, `416` on invalid range).
   - Set `Cache-Control: public, max-age=31536000, immutable`.
3. **Gzipped entries (`enc === 1`)**:
   - Applied automatically during packing to compressible text/structured formats (`.json`, `.txt`, `.html`, `.htm`, `.css`, `.js`, `.svg`, `.xml`, `.map`, `.webmanifest`) only when `gzipSync(buf, { level: 6 }).byteLength < buf.byteLength`. Never applied to pre-compressed media/binary formats.
   - **Critical Service Worker rule**: Per the Fetch Standard, browsers do **not** run HTTP content-decoding on synthetic Service Worker `new Response(...)` bodies. A Service Worker serving an `enc === 1` slice **must** pipe the chunk slice through `new DecompressionStream("gzip")` for non-`HEAD` requests and **omit** `Content-Encoding`, compressed `Content-Length`, and `Vary` — returning only `Content-Type: mime` and `Cache-Control: public, max-age=31536000, immutable`. Omitting those wire-encoding headers ensures Safari/WebKit, Chromium, HTML navigations (`manual/*.htm`), and Fetch Subresource Integrity (`fetch(url, { integrity })` against `data/manifest.json`) all handle the decoded stream cleanly without length mismatch or double-decode issues.
   - For `HEAD` in a Service Worker: return `200 OK` with `null` body, `Content-Type: mime`, and `Cache-Control` (no misleading compressed `Content-Length`).
   - For `Range` requests on `enc === 1`: never slice mid-gzip stream; ignore `Range` and return the full `200 OK` decoded response (RFC 9110 compliant).
   - *(Note: `sliceChunkRange` in `src/platforms/web/assets/packReader.ts` is for raw HTTP wire responses from a Node/edge server, where the server sends raw gzipped bytes with `Content-Encoding: gzip` + `Content-Length` + `Vary: Accept-Encoding`.)*
4. **HLS movies (`assets/movies/**`)**: Never look up or cache in pack chunks; always pass straight through to HTTP network fetch.
   - **Offline / unreachable movie behavior**: Movies attempt load normally first (so cached or local playback still works). When a load fails while offline (`navigator.onLine === false`), `attachVideoSource` skips the extra HLS network retry and both gameplay movies (`StoryMovie`) and auto-opened startup playback (`StartupMovie` when `autoOpened === true`) auto-skip cleanly. Transient online failures retain retry/skip controls (`StoryMovie`) or an explicit error notice with return button (`StartupMovie`).

### 1.5 Mapping `pack-index.json` into an External Host SW Manifest

When integrating into a host that manages its own content-addressed Service Worker (for example a two-tier `startup` vs `all` precache manifest):

| Artifact Class | Source in `dist-pack/<profile>/` | Host Cache Tier | Notes |
| --- | --- | --- | --- |
| App shell | `index.html`, `icon.svg`, `app.webmanifest`, `assets/index-*.js`, `assets/index-*.css`, `assets/*.worker-*.js`, `assets/opus-ml-*.js`, `assets/hls-*.js`, `pack-index.json` | `startup` (eager) | Small shell needed before first paint. |
| Boot chunks | `chunks[].group === "boot"` in `build-report.json` | `startup` | Small artwork and audio chunks for the title and opening. |
| Volatile chunks | `chunks[].group === "volatile"` | `startup` | Manifest, scenarios, scripts and manual. |
| Media chunks | `chunks[].group === "media"` | `all` | Fetch on demand and cache by hash. |
| Lazy HLS movies | `assets/movies/<stem>/{index.m3u8,init.mp4,seg_*.m4s}` | `passthrough` (network-only / HTTP cache) | Never precache into SW CacheStorage; streamed on demand via `hls.js`. |

To match the bundled worker under `<mountPrefix>`, use the following request flow.
1. Bypass `assets/movies/`, `chunks/`, and `pack-index.json`.
2. Look up `normalizePackPath(url.pathname, mountPrefix)` in `pack-index.json`.
3. Coalesce reads by chunk URL. Limit network downloads to three per worker, queue excess requests in arrival order, reject HTML responses and check `blob.size === chunkSizes[chunkIdx]`.
4. Slice `[offset, offset + length)` and apply the raw / `enc === 1` (`DecompressionStream("gzip")`) response rules above (reference: `tools/pack/sw-pack.js`).

#### Index persistence and chunk repair

- The builder embeds the first 16 hex digits of the index SHA-256 as `PACK_INDEX_REVISION` in `sw-pack.js`. An external worker must supply its own expected revision. Validate the index bytes and schema before use. Cache the index by its absolute scope URL so a restarted worker can serve cached assets offline. A different revision cannot substitute for a missing index.
- On activation, refresh the index and prune stale URLs only under the current scope’s `chunks/` prefix. Other mounts on the same origin share CacheStorage.
- A request such as `data/manifest.json?wa2-retry=1` refreshes its entire chunk. Wait for any in-flight read, bypass the saved blob, fetch with `cache: "reload"` and verify the size and SHA-256 filename prefix before replacing it. Coalesce overlapping repairs. A cache write failure still allows playback from the downloaded bytes.

---
## 2. 编码档位与真扩展名

| 档位 | 图像 | 语音 / BGM | 影片 |
| --- | --- | --- | --- |
| `balanced`（默认） | AVIF、WebP | 20k mono / 96k stereo Opus | SVT-AV1 CRF 28、128k AAC |
| `compact` | AVIF、WebP | 14k / 48k Opus | SVT-AV1 CRF 34、96k AAC |
| `high-quality` | AVIF、WebP | 32k / 128k Opus | SVT-AV1 CRF 26、128k AAC |
| `lossless` | PNG | 原始 Vorbis、WAV | 沿用 balanced 的 AV1 HLS，影片有损 |

三种有损档位按时长为音效选择 Opus 码率。以 balanced 为例，短、中、长分别为 48k、32k、40k。优化会保留场景、UI、音乐室、旧存档画廊与缩略图所需的文件。lossless 保留完整图像与音频，超过 16 MiB 的 WAV 按字节拆成 `.partbin`，解码前重新拼接。四档都让低分辨率影片编号指向对应的高清播放列表。原始 WMV3 位于无损母带。

存档和场景使用稳定的逻辑名称。引擎的 `mediaPath` 根据 `manifest.media.images`、`profile`、`wav` 映射成物理路径。浏览器只请求实际存在的格式，如 `.avif`、`.webp`、`.opus`（MIME 为 `audio/ogg`）。`manifest.movies` 直接给出播放列表路径。缓存键取决于源内容和编码参数，更改一个音频档位不会清空影片缓存。

### 2.1 Profile JSON Schema (`tools/pack-profiles/*.json`)

| Field | Type | Description |
| --- | --- | --- |
| `name` | `string` | Profile identifier (used in default output path `dist-pack/<name>` and `pack-index.json`). |
| `chunkSizeMiB` | `number` | Target maximum size in MiB per pack chunk (`20` recommended for HTTP/2+3 & CDN limits). |
| `pruneUnused` | `boolean` | Prune assets in `asset-pack/` unreachable from scenarios, UI, gallery, manual, and manifest. |
| `dedupByHash` | `boolean` | Alias byte-identical encoded assets within each chunk group to one stored slice. |
| `audio.format` | `"opus"` | Output container/codec (`audio/ogg` Ogg Opus). Native decode with automatic WASM fallback. |
| `audio.voice` | `OpusEncodeConfig` | `{ bitrate, application, channels?, compressionLevel }` for `assets/audio/voice/**`. |
| `audio.bgm` | `OpusEncodeConfig` | `{ bitrate, application, channels?, compressionLevel }` for `assets/audio/bgm/**`. |
| `audio.se.short` | `SeTierConfig & { maxSec }` | Opus settings for SE clips with probed duration `<= maxSec` (default `30` s). |
| `audio.se.mid` | `SeTierConfig & { maxSec }` | Opus settings for SE clips with `short.maxSec < duration <= maxSec` (default `120` s). |
| `audio.se.long` | `SeTierConfig` | Opus settings for SE clips with `duration > mid.maxSec` (long ambience & concert stems). |
| `images.bgs` | `BgImageConfig` | `{ format: "avif", crf, preset, alphaFallback: { format: "webp", quality, effort } }`. Opaque even-dimension PNGs encode to AVIF (`libsvtav1`); alpha or tiny/strip PNGs fall back to WebP. |
| `images.sprites` | `WebpEncodeConfig` | `{ format: "webp", quality, effort }` for alpha character sprites (`assets/sprites/**`). |
| `movies` | `MovieEncodeConfig` | `{ mode: "hls-lazy", drop480p, codec: "av1", crf, preset, audioCodec: "aac" \| "libfdk_aac", audioBitrate, hlsTimeSec }`. When `drop480p: true`, 480p keys in `data/manifest.json` alias to their 720p HLS playlists. |

## 3. Host Integration Playbook (SW + Cloud Saves)

### 3.1 Build Recipe for External Host SW

1. Build the bundle with `--external-sw`:
   ```bash
   node tools/build_dist_pack.ts \
     --external-sw \
     --out dist-pack/wa2-host
   ```
   This compiles the app with `WA2_PACK_BUILD=1` (relative `./` base) and `WA2_EXTERNAL_SW=1` (so `src/main.ts` skips `ensurePackServiceWorker()`), and omits `sw-pack.js` while emitting `pack-index.json`, `chunks/*.bin`, `assets/movies/**`, and `build-report.json`.
2. Mount `dist-pack/wa2-host/` at your desired sub-path (e.g. `/g/wa2/`).
3. Register your host Service Worker with scope covering `/g/wa2/`, reading `pack-index.json` per Section 1.4–1.5.
4. Inject your host bootstrap script into `index.html` (before the app module script `<script type="module" ...>`) to define `window.__WA2_BEFORE_BOOT__` and subscribe to `wa2:storage-change`.

### 3.2 `localStorage` Key Inventory

Typical total persisted size per player is **< 2 MiB** (hard profile schema cap: `8 MiB`).

#### Persistent Profile Keys (Exported/Imported by `window.__WA2_PROFILE__`)

| Key | Format | Description |
| --- | --- | --- |
| `wa2.settings` | JSON object | Volumes (`bgm`, `se`, `voice`, `voiceMix`), reading layout (`textSize`, `fontFamily`, `windowStyle`, `lineSpacing`, `dialogOpacity`), pacing (`textSpeed`, `autoDelay`, `timedDialogue`, `skipUnread`). |
| `wa2.input` | JSON object | Custom touch gestures, keyboard, and gamepad input preferences. |
| `wa2.startup` | `"0"` \| `"1"` | Startup movie auto-play preference. |
| `wa2.flags` | JSON `number[]` | Persistent route/ending completion flags across playthroughs. |
| `wa2.gallery.v1` | JSON `string[]` | Unlocked CG & scene gallery artwork IDs (`(ic\|root)\|assets/bgs/...`). |
| `wa2.journey.v1` | JSON `Decision[]` | Recorded choice history nodes for the route map / journey chart. |
| `wa2.read.<scene>` | Base64 bitset | Per-scene read-paragraph receipts (e.g. `wa2.read.1001`). |
| `wa2.save.auto` | JSON `SaveBlob` | Latest automatic stop save. |
| `wa2.save.quick` | JSON `SaveBlob` | Quick-save slot. |
| `wa2.save.0` .. `wa2.save.59` | JSON `SaveBlob` | 60 manual save slots (10 pages × 6 slots). |
| `wa2.deleted.v1` | JSON `DeletedSave[]` | Recently deleted manual saves trash bin (max 3 entries). |
| `wa2.checkpoints` | JSON `SaveBlob[]` | Rotating automatic backup checkpoints (max 8 entries). |

#### Transient / Device-Local Keys (Intentionally Excluded from Profile Sync)

| Key | Storage | Purpose |
| --- | --- | --- |
| `wa2.resume` | `sessionStorage` | Current tab reload/back-forward resume snapshot. |
| `wa2.pending-choice.v1` | `sessionStorage` | Pending choice replay during reload. |
| `wa2.preload.slowUntil` | `sessionStorage` | Transient slow-network preload backoff timestamp (`src/platforms/web/assets/network.ts`). |
| `wa2.quick-scenery.v1` | `sessionStorage` | Ephemeral quick-load scenery preview bitmap (`src/platforms/web/quickScenery.ts`). |
| `wa2.restore.v1` | `localStorage` | Local one-step undo snapshot staged before profile import. |
| `wa2.profile-revision` | `localStorage` | Local cross-tab transaction revision token. |

### 3.3 Host Runtime Hooks & Cloud Sync Snippet

Three generic hooks connect the game to an external host without coupling `wa2js` to any host API:

1. **`window.__WA2_BEFORE_BOOT__?: () => Promise<void> | void`**
   Awaited in `src/main.ts` **after** `window.__WA2_PROFILE__` is installed (and after bundled SW readiness when `sw-pack.js` is used) and **before** Vue mounts. Boot logs rejected promises and continues. The host must bound its own network requests.
2. **`window.addEventListener("wa2:storage-change", handler)`**
   Dispatched as `CustomEvent<{ kind: "manual" | "auto" | "settings" | "progress" | "import"; key: string | null; timestamp: number }>` only on actual persistent writes/deletes.
3. **`window.__WA2_PROFILE__`** (`{ exportAll(): string; importAll(raw: string): Promise<void>; keys(): string[] }`)
   Reuses the engine's canonical `wa2-web-profile` v1 serializer and strict atomic schema validator (`src/engine/persistence/profile.ts`). Calling `importAll(raw)` validates every entry, commits atomically, clears stale pending-choice state, refreshes in-memory input/settings state, and dispatches `wa2:storage-change` (`kind: "import"`).

#### Example Host Bootstrap Script (injected before the app module)

The host owns conflict resolution. Import only when the remote copy wins. After a local start, reconcile versions before uploading. This example keeps failed uploads dirty for the current page and retries on reconnect or the next write. Persist the dirty marker in host storage if it must survive reloads. Provide a visible `#sync-status` element outside `#root`.

```html
<script>
  (() => {
    const REMOTE_ENDPOINT = "/api/saves/wa2";
    let debounceTimer = null;
    let syncing = false;
    let dirty = false;
    let hydrating = false;

    async function pushSnapshot() {
      const bridge = window.__WA2_PROFILE__;
      if (!bridge) return;
      if (syncing) {
        dirty = true;
        return;
      }
      syncing = true;
      dirty = false;
      try {
        const snapshot = bridge.exportAll();
        const response = await fetch(REMOTE_ENDPOINT, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: snapshot,
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error("Upload HTTP " + response.status);
      } catch (err) {
        dirty = true;
        console.warn("Cloud save upload deferred:", err);
        return;
      } finally {
        syncing = false;
      }
      if (dirty) void pushSnapshot();
    }

    window.addEventListener("online", () => {
      if (dirty) schedulePush(true);
    });

    function schedulePush(immediate) {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (immediate) {
        debounceTimer = null;
        void pushSnapshot();
      } else {
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          void pushSnapshot();
        }, 3000);
      }
    }

    // 1. Hydrate localStorage from cloud via atomic validated importAll() before Vue mounts.
    //    `hydrating` suppresses the echo upload triggered by importAll()'s "import" event.
    window.__WA2_BEFORE_BOOT__ = async () => {
      try {
        const res = await fetch(REMOTE_ENDPOINT, { cache: "no-store", signal: AbortSignal.timeout(5000) });
        if (res.status === 404) return;
        if (!res.ok) throw new Error("Download HTTP " + res.status);
        const raw = await res.text();
        if (!raw) return;
        hydrating = true;
        await window.__WA2_PROFILE__.importAll(raw);
      } catch (err) {
        document.getElementById("sync-status").textContent = "Cloud save unavailable. Starting locally.";
        console.warn("Cloud save unavailable", err);
      } finally {
        hydrating = false;
      }
    };

    // 2. React to game persistence events: immediate for explicit saves/settings/imports,
    //    debounced for high-frequency autosaves and read-progress bitsets.
    window.addEventListener("wa2:storage-change", (event) => {
      if (hydrating) return;
      const { kind } = event.detail || {};
      if (kind === "manual" || kind === "settings" || kind === "import") {
        schedulePush(true);
      } else if (kind === "auto" || kind === "progress") {
        schedulePush(false);
      }
    });

    // 3. Example: restore an older cloud snapshot live after boot using full atomic validation.
    window.restoreCloudSnapshot = async (snapshotJson) => {
      await window.__WA2_PROFILE__.importAll(snapshotJson);
      window.location.reload();
    };
  })();
</script>
```
