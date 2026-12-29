import { fetchData, type Manifest } from "./manifest.ts";

async function read(m: Manifest, key: string, signal: AbortSignal, priority: RequestPriority) {
  const response = await fetchData("data/" + key, signal, m, priority);
  if (response.status !== 200 || /html/i.test(response.headers.get("Content-Type") ?? ""))
    throw new Error("Invalid response for " + key);
  const value = new TextDecoder("utf-8", { fatal: true }).decode(await response.arrayBuffer());
  if (!value || value.includes("\uFFFD") || /^\s*</.test(value)) throw new Error("Invalid text for " + key);
  return value;
}

import { SceneLibrary as Library } from "../../../engine/data/sceneLibrary.ts";
import type { ScenarioPort } from "../../../engine/ports/assets.ts";
const assets: ScenarioPort<AbortSignal> = {
  readText: read,
  prefetch(ms) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, ms);
    return { signal: controller.signal, abort, finish: () => clearTimeout(timer) };
  },
};
export class SceneLibrary extends Library<AbortSignal> {
  constructor(manifest: Manifest) {
    super(manifest, assets);
  }
}
