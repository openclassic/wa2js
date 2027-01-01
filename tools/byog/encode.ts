import { Worker, isMainThread, workerData } from "node:worker_threads";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { image, png } from "./images.ts";
import { hash, write } from "./media.ts";
import { movie } from "./movies.ts";

const master = "work/master/assets/";
async function convert(rel: string) {
  if (rel.endsWith(".bmp") && fs.existsSync(master + rel.replace(/bmp$/, "tga"))) return;
  if (workerData.lossless && rel.endsWith(".wav"))
    return write(workerData.pack + rel, fs.readFileSync(master + rel));
  const source = master + rel,
    dest =
      workerData.pack +
      rel
        .replace(/\.(tga|bmp)$/i, ".png")
        .replace(/\.wav$/i, ".ogg")
        .replace(/\.wmv$/i, ".mp4");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (rel.endsWith(".wmv")) return movie(source, dest);
  if (rel.endsWith(".ogg")) return fs.copyFileSync(source, dest, fs.constants.COPYFILE_FICLONE);
  const b = fs.readFileSync(source),
    bmp = rel.endsWith(".bmp"),
    wav = rel.endsWith(".wav");
  const mode = bmp ? (rel.endsWith("f0040.bmp") ? "rgb" : "mask") : "rgba";
  const cache = "work/media-cache/" + hash(b) + "-" + mode + (wav ? ".ogg" : ".png");
  if (!fs.existsSync(cache)) {
    const tmp = cache + "." + process.pid + "." + workerData.id + ".tmp";
    if (wav)
      await promisify(execFile)(process.env.FFMPEG || "ffmpeg", [
        "-v",
        "error",
        "-y",
        "-i",
        source,
        "-c:a",
        "libopus",
        "-b:a",
        "128k",
        "-f",
        "ogg",
        tmp,
      ]);
    else write(tmp, png(image(b, bmp), mode));
    fs.renameSync(tmp, cache);
  }
  fs.copyFileSync(cache, dest, fs.constants.COPYFILE_FICLONE);
  if (mode === "rgb") write(dest.replace(".png", "_mask.png"), png(image(b, true), "mask"));
}
if (!isMainThread) for (const rel of workerData.files) await convert(rel);

export async function encode(pack: string, lossless = false) {
  fs.mkdirSync("work/media-cache", { recursive: true });
  const jobs = 4,
    queues = Array.from({ length: jobs }, () => [] as string[]);
  let n = 0;
  for (const file of fs.readdirSync(master, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || /^mv\d\d1\.wmv$/i.test(file.name)) continue;
    queues[n++ % jobs].push(path.relative(master, path.join(file.parentPath, file.name)));
  }
  console.log("Encoding", n, "media files");
  await Promise.all(
    queues.map(
      (files, id) =>
        new Promise<void>((done, fail) => {
          const w = new Worker(new URL(import.meta.url), { workerData: { files, id, pack, lossless } });
          w.on("error", fail).on("exit", (code) => (code ? fail(Error("Encoder exit " + code)) : done()));
        }),
    ),
  );
}
