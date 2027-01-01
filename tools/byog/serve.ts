import fs from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { packContentType, resolvePackFile } from "../pack/files.ts";
const packRoot = path.resolve("asset-pack");
export const shell = [
  "fonts/wa2-reading-round.woff2",
  "fonts/OFL-ChillRound.txt",
  "icon.svg",
  "app.webmanifest",
  "third-party-audio.txt",
  "vorbis-worker-source.zip",
];
export function servePack(req: IncomingMessage, res: ServerResponse, next: () => void) {
  let url = (req.url ?? "").split("?")[0];
  try {
    for (let i = 0; i < 3 && url.includes("%"); i++) url = decodeURIComponent(url);
    if (url.includes("%")) throw new URIError("Excessive URL encoding");
  } catch {
    res.writeHead(400).end();
    return;
  }
  // Block direct Vite filesystem URLs as well as the virtual /oracle/ route.
  if (/\\|(?:^|\/)(?:oracle|asset-pack|dist-pack|work|public|\.\.)(?:\/|$)/i.test(url)) {
    res.writeHead(404).end();
    return;
  }

  if (shell.includes(url.slice(1)) && url.startsWith("/")) {
    res.setHeader(
      "Content-Type",
      url.endsWith(".svg")
        ? "image/svg+xml"
        : url.endsWith(".webmanifest")
          ? "application/manifest+json"
          : url.endsWith(".txt")
            ? "text/plain"
            : url.endsWith(".woff2")
              ? "font/woff2"
              : "application/zip",
    );
    res.end(fs.readFileSync("public" + url));
    return;
  }
  const type = packContentType(url);
  if (type?.startsWith("text/css") && !url.startsWith("/manual/")) return next();
  // Leave the frontend's own /assets/*.js and CSS to Vite.
  if (!type || !/^\/(data|assets|manual)\//.test(url)) return next();

  if (req.method !== "GET" && req.method !== "HEAD") return next();
  let file: string;
  let size: number;
  try {
    file = resolvePackFile(packRoot, url.slice(1));
    const stat = fs.statSync(file);
    if (!stat.isFile()) throw new Error("Not a file");
    size = stat.size;
  } catch {
    res.writeHead(404).end();
    return;
  }

  let start = 0;
  let end = size - 1;
  const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else {
      start = Math.max(0, size - Number(range[2]));
    }
    if (start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
      return;
    }
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Length", end - start + 1);
  res.setHeader("Accept-Ranges", "bytes");
  if (req.method === "HEAD" || !size) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(file, { start, end });
  res.on("close", () => stream.destroy());
  stream.on("error", (err) => res.destroy(err)).pipe(res);
}
