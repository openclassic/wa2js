import { mediaPath, type Manifest } from "../../../engine/core/media.ts";

let current: Pick<Manifest, "media"> = {};
export function configureMedia(manifest: Pick<Manifest, "media">) {
  current = manifest;
}
export function mediaUrl(url: string, part = 0) {
  if (!current.media || !url.startsWith("assets/")) return url;
  const path = url.split(/[?#]/, 1)[0];
  return encodeURI(mediaPath(current, decodeURIComponent(path), part)) + url.slice(path.length);
}
export function audioParts(url: string) {
  const path = url.split(/[?#]/, 1)[0];
  return current.media?.wav[decodeURIComponent(path)] ?? 1;
}
