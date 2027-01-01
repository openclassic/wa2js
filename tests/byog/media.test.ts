import { expect, test } from "vite-plus/test";
import { bgmTracks } from "../../tools/byog/media.ts";
import { mediaPath } from "../../src/engine/core/media.ts";
import { audioParts, configureMedia, mediaUrl } from "../../src/platforms/web/assets/media.ts";
import { packIntoChunks, type PackInputItem } from "../../tools/pack/chunker.ts";

const image = "assets/bgs/root/雨640x360.png";
const voice = "assets/audio/voice/root/v00727.ogg";
const effect = "assets/audio/se/root/se01063.ogg";

test.each(["balanced", "compact", "high-quality"])("%s resolves stable IDs to physical media", (profile) => {
  const webp = "assets/bgs/root/雨640x360.webp";
  const m = { media: { profile, images: { [image]: webp }, wav: {}, chunkSizeMiB: 20 } };
  expect(mediaPath(m, image)).toBe(webp);
  expect(mediaPath(m, voice)).toBe("assets/audio/voice/root/v00727.opus");
  expect(mediaPath(m, webp)).toBe(webp);
});

test("lossless keeps PNG and Vorbis and distinguishes PCM parts", () => {
  const media = { profile: "lossless", images: {}, wav: { [effect]: 4 }, chunkSizeMiB: 20 };
  expect(mediaPath({ media }, image)).toBe(image);
  expect(mediaPath({ media }, voice)).toBe(voice);
  expect(mediaPath({ media }, effect, 3)).toBe("assets/audio/se/root/se01063.wav.3.partbin");
  media.wav[effect] = 1;
  expect(mediaPath({ media }, effect)).toBe("assets/audio/se/root/se01063.wav");
});

test("lossless WAV retries resolve all parts of an encoded URL and preserve the suffix", () => {
  const id = "assets/audio/se/root/雨 音";
  const suffix = "?wa2-retry=2#clip";
  const url = encodeURI(id) + ".ogg" + suffix;
  configureMedia({ media: { profile: "lossless", images: {}, wav: { [id + ".ogg"]: 4 }, chunkSizeMiB: 20 } });
  try {
    expect(audioParts(url)).toBe(4);
    for (let i = 0; i < 4; i++) {
      expect(mediaUrl(url, i)).toBe(encodeURI(id) + ".wav." + i + ".partbin" + suffix);
    }
  } finally {
    configureMedia({});
  }
});

test("streaming preserves chunk offsets and aliases across flushes and rejects oversized entries", () => {
  const items: PackInputItem[] = ["a", "b", "a"].map((key, i) => ({
    relPath: "assets/audio/voice/root/" + i + ".opus",
    chunkGroup: "media",
    category: "voice",
    mime: "audio/ogg",
    dedupKey: key,
    bytes: () => Buffer.from(key.repeat(5)),
  }));
  const options = { profile: "balanced", chunkSizeBytes: 8, dedupByHash: true };
  const expected = packIntoChunks(items, options);
  const emitted = new Map<string, Uint8Array>();
  const streamed = packIntoChunks(items, { ...options, emit: (file, bytes) => emitted.set(file, bytes) });
  expect(streamed.index).toEqual(expected.index);
  expect(streamed.summaries).toEqual(expected.summaries);
  expect(streamed.summaries.map((s) => s.logicalFiles)).toEqual([2, 1]);
  for (const chunk of expected.chunks) expect(emitted.get(chunk.file)).toEqual(chunk.bytes);
  expect(() => packIntoChunks(items, { ...options, chunkSizeBytes: 4 })).toThrow(/exceeds/);
});

test("BGM suffixes determine intro and loop even when the PAK stores B first", () => {
  const a = { name: "BGM_031_A.OGG", stem: "bgm00053" };
  const b = { name: "BGM_031_B.OGG", stem: "bgm00052" };
  const single = { name: "BGM_032.OGG", stem: "bgm00054" };
  expect(bgmTracks([b, single, a])).toEqual({ 31: [a.stem, b.stem], 32: [single.stem] });
  expect(() => bgmTracks([a])).toThrow();
  expect(() => bgmTracks([b])).toThrow();
  expect(() => bgmTracks([a, a, b])).toThrow();
  expect(() => bgmTracks([a, b, { ...single, name: "BGM_31.OGG" }])).toThrow();
  expect(() => bgmTracks([a, { ...b, name: "BGM_31_B.OGG" }])).toThrow();
});
