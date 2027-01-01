import { readFileSync } from "node:fs";
import { mediaPath, type Manifest } from "../../src/engine/core/media.ts";

const manifest: Manifest = JSON.parse(readFileSync("asset-pack/data/manifest.json", "utf8"));
export function localMedia(id: string) {
  return "asset-pack/" + mediaPath(manifest, decodeURIComponent(id));
}
