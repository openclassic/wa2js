import { readFileSync } from "node:fs";
import { mediaPath } from "../src/engine/core/media.ts";

export const manifest = JSON.parse(readFileSync(new URL("../asset-pack/data/manifest.json", import.meta.url)));
export const mediaUrl = (base, id) => new URL(mediaPath(manifest, id), base).href;
