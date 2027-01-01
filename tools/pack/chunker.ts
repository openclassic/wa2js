import { createHash } from "node:crypto";
import { extname } from "node:path";
import { gzipSync } from "node:zlib";
import type { PackEncoding, PackFileTuple, PackIndex } from "../../src/platforms/web/assets/packReader.ts";
import type { ChunkGroup, ChunkSummary } from "./types.ts";

const COMPRESSIBLE_EXTENSIONS = new Set([
  ".json",
  ".txt",
  ".html",
  ".htm",
  ".css",
  ".js",
  ".svg",
  ".xml",
  ".map",
  ".webmanifest",
]);

export function isCompressibleAsset(relPath: string): boolean {
  return COMPRESSIBLE_EXTENSIONS.has(extname(relPath).toLowerCase());
}

export interface PackInputItem {
  relPath: string;
  category: string;
  chunkGroup: ChunkGroup;
  dedupKey: string;
  mime: string;
  bytes: Uint8Array | (() => Uint8Array);
}

export interface PackedChunkData {
  file: string;
  group: ChunkGroup;
  bytes: Uint8Array;
  rawBytes: number;
  uniqueEntries: number;
  logicalFiles: number;
  gzipEntries: number;
}

export interface GzipStats {
  entries: number;
  rawBytes: number;
  packedBytes: number;
  savedBytes: number;
}

export interface CategoryPackStats {
  rawBytes: number;
  packedBytes: number;
  gzipEntries: number;
  gzipRawBytes: number;
  gzipPackedBytes: number;
}

export interface PackChunksOutput {
  index: PackIndex;
  chunks: PackedChunkData[];
  summaries: ChunkSummary[];
  dedupAliases: number;
  gzip: GzipStats;
  categoryStats: Record<string, CategoryPackStats>;
}

const CATEGORY_ORDER: Record<string, number> = {
  bgs: 1,
  sprites: 2,
  bgm: 3,
  se: 4,
  voice: 5,
  fonts: 6,
  data: 10,
  manual: 11,
  shell: 12,
};

function compareItems(a: PackInputItem, b: PackInputItem): number {
  const catDiff = (CATEGORY_ORDER[a.category] ?? 99) - (CATEGORY_ORDER[b.category] ?? 99);
  if (catDiff !== 0) return catDiff;
  return a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0;
}

/**
 * Deterministically pack logical files into immutable content-addressed chunks.
 * Stable media ("media") and volatile scripts/data ("volatile") are never mixed
 * in the same chunk so updating code/metadata never invalidates media chunk hashes.
 */
export function packIntoChunks(
  items: readonly PackInputItem[],
  options: {
    profile: string;
    chunkSizeBytes: number;
    dedupByHash: boolean;
    // Stream completed chunks to disk instead of retaining the entire pack.
    emit?: (file: string, bytes: Uint8Array) => void;
  },
): PackChunksOutput {
  const sorted = [...items].sort(compareItems);
  const mimes: string[] = [];
  const mimeMap = new Map<string, number>();
  const getMimeIdx = (mime: string): number => {
    let idx = mimeMap.get(mime);
    if (idx === undefined) {
      idx = mimes.length;
      mimes.push(mime);
      mimeMap.set(mime, idx);
    }
    return idx;
  };

  const chunks: PackedChunkData[] = [];
  const summaries: ChunkSummary[] = [];
  const files: Record<string, PackFileTuple> = {};
  let dedupAliases = 0;
  let gzipEntriesTotal = 0;
  let gzipRawBytesTotal = 0;
  let gzipPackedBytesTotal = 0;
  const categoryStats: Record<string, CategoryPackStats> = {};
  const ensureCat = (cat: string): CategoryPackStats => {
    let s = categoryStats[cat];
    if (!s) {
      s = { rawBytes: 0, packedBytes: 0, gzipEntries: 0, gzipRawBytes: 0, gzipPackedBytes: 0 };
      categoryStats[cat] = s;
    }
    return s;
  };

  for (const group of ["boot", "media", "volatile"] as const) {
    const limit =
      group === "boot" ? Math.min(4 * 1024 * 1024, options.chunkSizeBytes) : options.chunkSizeBytes;
    const groupItems = sorted.filter((item) => item.chunkGroup === group);
    if (!groupItems.length) continue;

    // A visit to the title alone should not pull down prologue music.
    if (group === "boot") {
      groupItems.sort(
        (a, b) =>
          Number(a.relPath.startsWith("assets/audio/")) - Number(b.relPath.startsWith("assets/audio/")),
      );
    }

    // Deduplicate within each chunk group so volatile metadata never accidentally aliases media.
    const seenByKey = new Map<
      string,
      { chunkIdx: number; offset: number; length: number; mimeIdx: number; enc: PackEncoding }
    >();

    interface PendingChunk {
      parts: Uint8Array[];
      size: number;
      rawBytes: number;
      uniqueEntries: number;
      logicalFiles: number;
      gzipEntries: number;
    }

    let current: PendingChunk | null = null;

    const flushCurrent = () => {
      if (!current) return;
      const bytes = Buffer.concat(current.parts, current.size);
      const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      const file = "chunks/" + hash + ".bin";
      const { rawBytes, uniqueEntries, logicalFiles, gzipEntries } = current;
      const info = { file, group, rawBytes, uniqueEntries, logicalFiles, gzipEntries };
      summaries.push({ ...info, bytes: bytes.length });
      if (options.emit) options.emit(file, bytes);
      else chunks.push({ ...info, bytes });
      current = null;
    };

    const firstAudio =
      group === "boot" && groupItems.find((item) => item.relPath.startsWith("assets/audio/"));
    for (const item of groupItems) {
      if (item === firstAudio) flushCurrent();
      const mimeIdx = getMimeIdx(item.mime);
      const compressible = isCompressibleAsset(item.relPath);
      const dedupLookup = options.dedupByHash ? `${item.dedupKey}|${mimeIdx}|${compressible ? 1 : 0}` : "";
      if (options.dedupByHash) {
        const existing = seenByKey.get(dedupLookup);
        if (existing) {
          files[item.relPath] =
            existing.enc === 1
              ? [existing.chunkIdx, existing.offset, existing.length, existing.mimeIdx, 1]
              : [existing.chunkIdx, existing.offset, existing.length, existing.mimeIdx];
          if (existing.chunkIdx < summaries.length) {
            summaries[existing.chunkIdx].logicalFiles++;
            if (!options.emit) chunks[existing.chunkIdx].logicalFiles++;
          } else if (current) current.logicalFiles++;
          dedupAliases++;
          continue;
        }
      }

      const raw = typeof item.bytes === "function" ? item.bytes() : item.bytes;
      let storedBytes = raw;
      let enc: PackEncoding = 0;
      if (compressible) {
        const gz = gzipSync(raw, { level: 6 });
        if (gz.byteLength < raw.byteLength) {
          storedBytes = gz;
          enc = 1;
        }
      }

      if (storedBytes.byteLength > options.chunkSizeBytes)
        throw Error("Asset exceeds chunk limit: " + item.relPath);
      const catStat = ensureCat(item.category);
      catStat.rawBytes += raw.byteLength;
      catStat.packedBytes += storedBytes.byteLength;
      if (enc === 1) {
        catStat.gzipEntries++;
        catStat.gzipRawBytes += raw.byteLength;
        catStat.gzipPackedBytes += storedBytes.byteLength;
        gzipEntriesTotal++;
        gzipRawBytesTotal += raw.byteLength;
        gzipPackedBytesTotal += storedBytes.byteLength;
      }

      if (current && current.size > 0 && current.size + storedBytes.byteLength > limit) {
        flushCurrent();
      }
      if (!current) {
        current = {
          parts: [],
          size: 0,
          rawBytes: 0,
          uniqueEntries: 0,
          logicalFiles: 0,
          gzipEntries: 0,
        };
      }

      const chunkIdx = summaries.length;
      const offset = current.size;
      const length = storedBytes.byteLength;
      current.parts.push(storedBytes);
      current.size += length;
      current.rawBytes += raw.byteLength;
      current.uniqueEntries++;
      current.logicalFiles++;
      if (enc === 1) current.gzipEntries++;

      files[item.relPath] =
        enc === 1 ? [chunkIdx, offset, length, mimeIdx, 1] : [chunkIdx, offset, length, mimeIdx];
      if (options.dedupByHash) {
        seenByKey.set(dedupLookup, { chunkIdx, offset, length, mimeIdx, enc });
      }
    }
    flushCurrent();
  }

  const index: PackIndex = {
    version: 1,
    profile: options.profile,
    chunkSizeMiB: Math.round((options.chunkSizeBytes / (1024 * 1024)) * 100) / 100,
    chunks: summaries.map((c) => c.file),
    chunkSizes: summaries.map((c) => c.bytes),
    mimes,
    files,
  };

  const gzip: GzipStats = {
    entries: gzipEntriesTotal,
    rawBytes: gzipRawBytesTotal,
    packedBytes: gzipPackedBytesTotal,
    savedBytes: gzipRawBytesTotal - gzipPackedBytesTotal,
  };

  return { index, chunks, summaries, dedupAliases, gzip, categoryStats };
}
