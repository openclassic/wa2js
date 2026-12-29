/** Manifest lookup helpers: scope + file resolution for web assets. */
import { configurePlates } from "../../../output/video/imageCache.ts";
import { observeStartup } from "./network.ts";
import type { Manifest } from "../../../engine/core/media.ts";
export * from "../../../engine/data/manifest.ts";

let cached: Manifest | null = null;

// The same digest is required when playing a scene and validating a saved cursor.
export function fetchData(
  path: string,
  signal?: AbortSignal,
  m = cached,
  priority: RequestPriority = "auto",
) {
  const integrity = m?.integrity?.[path.slice("data/".length)];
  if (m?.integrity && !integrity) throw new Error("Missing digest for " + path);
  return fetch(path, { signal, integrity, cache: "no-cache", priority });
}

export async function loadManifest(): Promise<Manifest> {
  if (cached) return cached;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let data;
  try {
    const response = await fetch("data/manifest.json", { cache: "no-cache", signal: controller.signal });
    if (!response.ok) throw new Error();
    data = await response.json();
  } catch {
    throw new Error("资源清单加载失败，请检查网络后重试");
  } finally {
    clearTimeout(timeout);
  }
  if (
    !Array.isArray(data?.scripts?.root) ||
    !Array.isArray(data?.icScenes) ||
    !data.bgs ||
    !data.sprites ||
    !data.sound ||
    !data.movies
  )
    throw new Error("资源清单不完整，请重新加载");
  observeStartup();
  cached = data as Manifest;
  configurePlates(cached.losslessPlates, cached.entryPreviews);
  return cached;
}

export { getImage } from "../../../output/video/imageCache.ts";
