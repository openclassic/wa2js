import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

export async function movie(source: string, dest: string) {
  const ffmpeg = process.env.FFMPEG || "ffmpeg";
  const digest = createHash("sha256").update(fs.readFileSync(source)).digest("hex");
  const cache = "work/media-cache/" + digest + ".mp4";
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (!fs.existsSync(cache)) {
    const tmp = cache + "." + randomUUID() + ".tmp.mp4";
    await promisify(execFile)(ffmpeg, [
      "-v",
      "error",
      "-y",
      "-i",
      source,
      "-vsync",
      "vfr",
      "-c:v",
      "libx264",
      "-threads",
      "4",
      "-preset",
      "ultrafast",
      "-crf",
      "18",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      tmp,
    ]);
    fs.renameSync(tmp, cache);
  }
  fs.copyFileSync(cache, dest, fs.constants.COPYFILE_FICLONE);
}
