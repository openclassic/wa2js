# wa2js

[![License](https://img.shields.io/badge/license-MITNC--1.0-blue)](LICENSE)

[wa2js](https://github.com/openclassic/wa2js) is a portable TypeScript engine for the PC edition of *WHITE ALBUM 2*. Its web player supports keyboard, mouse, touch and gamepad input, browser saves, scene replay and the music room.

**Bring your own game.** This repository includes no game assets. Use a legally obtained PC installation. Keep the source files, extracted data, captures and playable builds private.

## Quick start

Install Node.js 24.11 or newer, npm and FFmpeg. Copy the installed game into `work/source/` or `work/source/WhiteAlbum2/`, keeping the root and IC archives together.

```sh
npm ci
npm run assets:setup
npm run dev
```

Setup extracts into `work/master/`, prepares browser media in `asset-pack/` and verifies the result. To read another installation directory, use `npm run assets:setup -- --source <directory>`. See [local import](docs/BYOG.md) for required codecs and archive details.

The importer reads the Japanese original and, when installed, the optional Windows Chinese v2.00 patch. With both banks available, Chinese is the default. Pass `--lang ja` to setup for a Japanese default. Switch **简体中文 ↔ 日本語** during play under **语言 / Language** in settings. Both banks share scenario positions and audio.

Press Space or click to advance. Space never selects a choice. Use the arrow keys and Enter to confirm a choice, Esc for the menu and F1 for controls. Saves live in the browser. Export progress from the load screen before clearing site data.

## Builds

`npm run build` writes the application shell to `dist/`. Run `npm run preview` to serve it with local media. Without a pack, both dev and preview show setup instructions.

| Local playable build | Profile | Output |
| --- | --- | --- |
| `npm run pack:default` | Balanced | `dist-pack/default/` |
| `npm run pack:compact` | Compact | `dist-pack/compact/` |
| `npm run pack:hq` | High quality | `dist-pack/hq/` |

See [packaging and host integration](docs/PACKAGING_AND_INTEGRATION.md) for chunking, media encoding and service worker options.

## Architecture

See the [development log and troubleshooting guide](docs/devlog/README.md) (in Chinese) for design decisions, native comparisons and regression tests.

The engine uses MVVM with ports and adapters. [Architecture checks](tools/test_arch_boundaries.mjs) enforce dependency direction and compile the portable core against ES2022 without DOM types.

- `src/engine/` owns the scenario interpreter, session, save formats, view models and render plans.
- `src/platforms/web/` adapts storage, input, media, scheduling and Canvas to browser APIs.
- `src/views/vue/` binds Vue components to view models. `src/main.ts` assembles the application.

The play loop sleeps on a fully revealed static line and pauses behind dialogs and in hidden tabs. Animated stage rendering is paced at up to 60 Hz. The small desktop page cue uses a separate stepped timer that rests after 30 seconds.

## Verification

Without game files, run `npm run check`, `npm run test:unit` and `npm run build`. With a complete Chinese pack, run `npm test` for headless and integration coverage. `npm run test:energy` measures idle callbacks, canvas writes and gamepad polling in Chromium. Set `CHROME` to a local Chromium executable if needed.

The [native verification guide](tools/oracle/README.md) describes two differential tests using private PC files. `npm run test:oracle` runs selected x86-32 VM routines in Unicorn. `npm run test:oracle:render` compares browser frames with Wine32 D3D9 captures and checks DirectSound commands and playback starts. These tests cover selected behavior and do not establish full emulation or sample-exact audio.

## License and acknowledgments

The engine is distributed under [LicenseRef-MITNC-1.0](LICENSE). *WHITE ALBUM 2* belongs to Leaf / AQUAPLUS and its respective rights holders. Game files and third-party patches are outside the engine license. See the [audio dependency notices](public/third-party-audio.txt).
