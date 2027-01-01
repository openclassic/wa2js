# Local PC asset import

Use a personal installation with the root and IC archives intact. Keep raw files, generated packs and oracle data private. Run `npm ci` on Node 24.11 or newer. Use `npm run assets:setup` for the first three steps, then `npm run dev` to play.

1. `npm run assets:extract -- --source work/source --lang zh` reads the installation directly or under a WhiteAlbum2 child. It writes a fresh `work/master/` with native media, runtime data and private oracle records. No transcoder or installed executable runs during extraction.
2. `npm run assets:optimize` uses four workers, a local cache and FFmpeg with WMV3, WMA, libx264, AAC and libopus support. Set `FFMPEG` to override the executable. It writes PNG, Vorbis passthrough, Opus effects, MP4, runtime data, SHA-256 inventory and an isolated oracle under `asset-pack/`. The HTML help points to the separately installed manual. CHM content is not imported.
3. `npm run assets:verify` checks file hashes, signatures, scripts and media resolution. `npm run build` builds the shell. Dev and preview mount the local media separately. With Chromium available through Playwright or `CHROME`, run `npm run test:byog-smoke`.
4. `npm run pack:default`, `npm run pack:compact` and `npm run pack:hq` build local distributions under `dist-pack/<profile>/`. These profiles also need FFmpeg with libsvtav1 and WebP support. Only data, assets and manual files are pack inputs.

## Language and native records

Omit the language to select Chinese when ck-gal.pak is installed. Use `--lang ja` for script.pak with fnt.pak. Both languages are emitted when installed. The flag selects the default. A Japanese-only installation produces just the Japanese bank. The importer requires identical BNR bytes and equal token counts for each shared scene. The UI and full regression suite assume Chinese. The IC package provides the IC membership list and independent native records. The combined root package supplies the playable IC and CC scripts.

Japanese uses Windows Shift-JIS. Chinese v2.00 uses ck-gal.pak with fon.pak. The installed executable names these at file offsets 0xA1B60 and 0xA1BC0. The 14pt sheet has 80 columns of 24-pixel cells. The existing Unicode transcription in `tools/chinese.txt` begins at cell 748. The historical font index assigns codes 889F through 9BD6 in 189-slot rows, including trail 7F and skipping 9873 through 989E. The importer checks the Chinese sheet digest and rejects unknown cells. The installer is unnecessary.

The manifest records the default under `lang` and maps language codes to text directories under `locales`. The default stays at `data/scripts/root/<id>.txt`. The second language lives at `data/locales/<lang>/<id>.txt`. Both have per-file integrity digests. The languages share a single scenario, token indices and media. With both banks present, Settings → 语言 / Language switches dialogue, history and choices in place. Save positions use the shared scenario indices.

Runtime scenario indices still address the projected story stream, with parallel visual and audio cues. Five non-story scripts retain their existing end stubs. Use `oracle/<scope>/<archive>/` for original bytes, declaration tables, labels, statement offsets, signed words, function IDs, wait bits and call offsets. In 2001 the function tags at 0x1554, 0x1570, 0x1598 and 0x15B4 are SetMessageE, EndMessage, WR and WaitTimer respectively. Raw operands retain the 37000 deadline and original mixer values. See the [native oracle](../tools/oracle/README.md) for the scope of differential testing.

Use `npm run test:unit` and `npm run check` without a game installation. Run `npm test` with a complete Chinese pack.

## Transition sources for the renderer

Both master and optimized oracle trees retain each unpacked BMP, TGA, AMP, ANI and PSH under its original name in `oracle/<scope>/<bank>/`. The scope is `root` or `ic`. Banks include `grp`, `bak`, `char` and `loose` for overrides. For example, use the original f0040 BMP for both its RGB cover and its fourth-byte rule mask. The browser PNGs and shared URLs are derivatives. Use the raw ANI and shader files for effects that the current renderer does not implement.

`assets:verify` compares these files and the script sources with the decoded member hashes in `oracle/members.json`. It checks the private instruction listings against raw BNR words, delimiters, offsets, function declarations, wait flags and final words, including the catch and other non-story programs. These inputs are excluded from web serving and distribution chunks.
