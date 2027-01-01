import { spawnSync } from "node:child_process";
import fs from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--help") || (!args.includes("--source") && !fs.existsSync("work/source"))) {
  console.log(
    "Place your PC installation in work/source or run npm run assets:setup -- --source <dir> [--lang ja|zh] [--profile balanced|compact|high-quality|lossless]. Set FFMPEG to a local FFmpeg with WMV3, H.264, WebP, Opus and SVT-AV1 support.",
  );
  process.exit(args.includes("--help") ? 0 : 1);
}
const i = args.indexOf("--profile");
const profile = i === -1 ? [] : args.splice(i, 2);
for (const stage of ["extract", "optimize", "verify"]) {
  console.log("Running assets:" + stage);
  const result = spawnSync(
    process.execPath,
    ["tools/" + stage + "_assets.ts", ...(stage === "extract" ? args : stage === "optimize" ? profile : [])],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log("Ready. Start with npm run dev or build a local distribution with npm run pack.");
