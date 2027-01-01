import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { media } from "./byog/media.ts";
import { extractManual } from "./byog/manual.ts";
import { scripts } from "./byog/scripts.ts";

const { values } = parseArgs({
  options: { source: { type: "string", default: "work/source" }, lang: { type: "string" } },
});
let source = fs.realpathSync(values.source);
if (fs.existsSync(path.join(source, "WhiteAlbum2")))
  source = fs.realpathSync(path.join(source, "WhiteAlbum2"));
const lang = values.lang ?? (fs.existsSync(path.join(source, "ck-gal.pak")) ? "zh" : "ja");
assert(lang === "zh" || lang === "ja", "Choose --lang zh or --lang ja");
assert(
  fs.existsSync(path.join(source, lang === "zh" ? "ck-gal.pak" : "script.pak")),
  "Missing script archive",
);
fs.mkdirSync("work", { recursive: true });
const master = path.resolve("work/master");
assert(!source.startsWith(master) && !master.startsWith(source + path.sep), "Source and output overlap");
const temp = fs.mkdtempSync("work/import-");
extractManual(source, temp);
media(source, temp);
for (const exe of ["WA2.exe", "WA2_chs.exe"])
  if (fs.existsSync(path.join(source, exe)))
    fs.copyFileSync(path.join(source, exe), path.join(temp, "oracle", exe));
scripts(temp, lang);
if (fs.existsSync(master)) fs.renameSync(master, temp + "-previous");
fs.renameSync(temp, master);
fs.rmSync(temp + "-previous", { recursive: true, force: true });
console.log("Master ready", lang);
