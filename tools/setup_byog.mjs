import { spawnSync } from "node:child_process";
import fs from "node:fs";
const args = process.argv.slice(2);
if (args.includes("--help") || (!args.includes("--source") && !fs.existsSync("work/source"))) {
  console.log(
    "Place your PC installation in work/source or run npm run assets:setup -- --source <dir> [--lang ja|zh]. Set FFMPEG to a local FFmpeg with WMV3, H.264 and Opus support.",
  );
  process.exit(args.includes("--help") ? 0 : 1);
}
for (const stage of ["extract", "optimize", "verify"]) {
  console.log("Running assets:" + stage);
  const result = spawnSync(
    process.execPath,
    ["tools/" + stage + "_assets.ts", ...(stage === "extract" ? args : [])],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log("Ready. Start with npm run dev or build a local distribution with npm run pack.");
