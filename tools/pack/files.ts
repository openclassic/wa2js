import fs from "node:fs";
import path from "node:path";

const types: Record<string, string> = {
  ".wav": "audio/wav",
  ".partbin": "application/octet-stream",
  ".json": "application/json; charset=utf-8",
  ".avif": "image/avif",
  ".webp": "image/webp",
  ".png": "image/png",
  ".opus": "audio/ogg",
  ".ogg": "audio/ogg",
  ".txt": "text/plain; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".m3u8": "application/vnd.apple.mpegurl",
  ".m4s": "video/iso.segment",
  ".mp4": "video/mp4",
};

export function packContentType(file: string): string | undefined {
  return types[path.extname(file).toLowerCase()];
}

// A manifest path can end up inside a binary chunk, where an output filename audit cannot see it.
export function resolvePackFile(root: string, relative: string): string {
  const [tree] = relative.split("/");
  const realRoot = fs.realpathSync.native(root);
  const file = path.resolve(realRoot, relative);
  if (
    (tree !== "assets" && tree !== "data" && tree !== "manual") ||
    !packContentType(relative) ||
    /\\|(?:^|\/)(?:\.\.?|work|asset-pack|oracle)(?:\/|$)/i.test(relative) ||
    !file.startsWith(path.resolve(realRoot, tree) + path.sep) ||
    fs.realpathSync.native(file) !== file
  ) {
    throw new Error("Invalid asset pack path: " + relative);
  }
  return file;
}

export function assertCleanDist(dir: string): void {
  for (const entry of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (
      /^(oracle|work|asset-pack)$|\.(exe|pak|dat|bnr|dll|fnc|vrb|tga|bmp|amp|ani|psh|wmv|wav|ass)$/i.test(entry.name) ||
      entry.isSymbolicLink()
    ) {
      throw new Error("Forbidden distribution entry: " + path.join(entry.parentPath, entry.name));
    }
  }
}
