import fs from "node:fs";
import { basename, extname, join } from "node:path";
import type { Manifest } from "../../src/engine/core/media.ts";
import { canEncodeAvifSafely, inspectPng, probeAudioDuration } from "./mediaProbe.ts";
import { collectReachableAssets } from "./reachability.ts";
import {
  computeEncodeKey,
  runWithConcurrency,
  selectSeEncodeSpec,
  sha256Buffer,
  transcodeFileArtifact,
  transcodeMovieHls,
} from "./transcode.ts";
import type { EncodeSpec, PackProfile } from "./types.ts";
import { write } from "../byog/media.ts";
const cache = ".cache/transcode-cache";

export function rewriteManifestMovies(manifest: Manifest, profile: PackProfile): Manifest {
  const rewrittenMovies: Record<string, string | null> = {};
  const hdStems = new Map<string, string>();

  for (const [key, rel] of Object.entries(manifest.movies)) {
    if (!rel) continue;
    if (profile.movies.drop480p && key.endsWith("1")) continue;
    const stem = basename(rel, extname(rel));
    const hlsPath = `assets/movies/${stem}/index.m3u8`;
    rewrittenMovies[key] = hlsPath;
    hdStems.set(key, hlsPath);
  }

  if (profile.movies.drop480p) {
    for (const [key, rel] of Object.entries(manifest.movies)) {
      if (!rel || !key.endsWith("1")) continue;
      const hdKey = `${key.slice(0, -1)}0`;
      const hdPath = hdStems.get(hdKey);
      if (hdPath) rewrittenMovies[key] = hdPath;
    }
  }

  return {
    ...manifest,
    movies: rewrittenMovies,
  };
}

function specFor(relPath: string, srcBuf: Buffer, profile: PackProfile): EncodeSpec {
  const category = relPath.split("/")[relPath.startsWith("assets/audio/") ? 2 : 1];
  let encodeSpec: EncodeSpec = { kind: "passthrough" };

  if (category === "voice") {
    encodeSpec = {
      kind: "opus",
      bitrate: profile.audio.voice.bitrate,
      application: profile.audio.voice.application,
      channels: profile.audio.voice.channels,
      compressionLevel: profile.audio.voice.compressionLevel,
    };
  } else if (category === "bgm") {
    encodeSpec = {
      kind: "opus",
      sampleTimestamps: true,
      bitrate: profile.audio.bgm.bitrate,
      application: profile.audio.bgm.application,
      channels: profile.audio.bgm.channels,
      compressionLevel: profile.audio.bgm.compressionLevel,
    };
  } else if (category === "se") {
    const duration = probeAudioDuration(srcBuf);
    encodeSpec = selectSeEncodeSpec(profile, duration);
  } else if (category === "bgs") {
    const pngInfo = inspectPng(srcBuf);
    if (canEncodeAvifSafely(pngInfo)) {
      encodeSpec = {
        kind: "avif",
        crf: profile.images.bgs.crf,
        preset: profile.images.bgs.preset,
      };
    } else {
      encodeSpec = {
        kind: "webp",
        quality: profile.images.bgs.alphaFallback.quality,
        effort: profile.images.bgs.alphaFallback.effort,
      };
    }
  } else if (category === "sprites") {
    encodeSpec = {
      kind: "webp",
      quality: profile.images.sprites.quality,
      effort: profile.images.sprites.effort,
    };
  }

  return encodeSpec;
}

export async function optimize(dir: string, manifest: Manifest, profile: PackProfile) {
  const lossless = profile.name === "lossless";
  const { allPublicFiles, reachable } = collectReachableAssets(".", dir, manifest, {
    drop480p: profile.movies.drop480p,
  });
  const media: NonNullable<Manifest["media"]> = {
    profile: profile.name,
    images: {},
    wav: {},
    chunkSizeMiB: profile.chunkSizeMiB,
  };
  let hits = 0,
    misses = 0;
  const movies: string[] = [];
  const seen = new Map<string, Promise<string>>();
  await runWithConcurrency(allPublicFiles, 6, async (rel) => {
    if (!rel.startsWith("assets/")) return;
    const file = join(dir, rel);
    if (!reachable.has(rel) && ((profile.pruneUnused && !lossless) || rel.startsWith("assets/movies/")))
      return fs.unlinkSync(file);
    if (rel.startsWith("assets/movies/")) {
      movies.push(rel);
      return;
    }
    if (lossless) {
      if (rel.endsWith(".wav")) {
        // Large PCM effects exceed a single pack tuple. Reassemble before decode.
        const data = fs.readFileSync(file),
          size = 16 * 1024 * 1024;
        const key = rel.replace(/\.wav$/, ".ogg");
        media.wav[key] = Math.ceil(data.length / size);
        if (data.length > size) {
          for (let i = 0; i < data.length; i += size)
            write(file + "." + i / size + ".partbin", data.subarray(i, i + size));
          fs.unlinkSync(file);
        }
      }
      return;
    }
    const bytes = fs.readFileSync(file);
    const spec = specFor(rel, bytes, profile);
    if (spec.kind === "passthrough") return;
    const key = computeEncodeKey(sha256Buffer(bytes), spec);
    const dest = rel.replace(/\.[^.]+$/, "." + spec.kind);
    if (rel.endsWith(".png")) media.images[rel] = dest;
    const target = join(dir, dest);
    const first = seen.get(key);
    if (first) fs.copyFileSync(await first, target, fs.constants.COPYFILE_FICLONE);
    else {
      const result = transcodeFileArtifact(file, spec, key, cache).then((r) => {
        if (r.cacheHit) hits++;
        else misses++;
        fs.writeFileSync(target, r.bytes);
        return target;
      });
      seen.set(key, result);
      await result;
    }
    fs.unlinkSync(file);
  });
  for (const rel of movies.sort()) {
    const file = join(dir, rel);
    const { crf, preset, audioCodec, audioBitrate, hlsTimeSec } = profile.movies;
    const spec = { kind: "hls-av1" as const, crf, preset, audioCodec, audioBitrate, hlsTimeSec };
    const key = computeEncodeKey(sha256Buffer(fs.readFileSync(file)), spec);
    const result = await transcodeMovieHls(file, spec, key, cache, file.slice(0, -4));
    if (result.cacheHit) hits++;
    else misses++;
    fs.unlinkSync(file);
  }
  if (!lossless && profile.pruneUnused)
    for (const kind of ["bgs", "sprites"] as const)
      for (const [bank, names] of Object.entries(manifest[kind]))
        manifest[kind][bank] = names.filter(
          (name) => media.images["assets/" + kind + "/" + bank + "/" + name + ".png"],
        );
  manifest.movies = rewriteManifestMovies(manifest, profile).movies;
  manifest.media = media;
  console.log(profile.name, { hits, misses, movies: movies.length });
}
