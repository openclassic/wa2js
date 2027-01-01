import fs from "node:fs";
import { encode } from "./byog/encode.ts";
import { inventory } from "./byog/inventory.ts";
import { write } from "./byog/media.ts";
const master = "work/master",
  out = fs.mkdtempSync("work/optimize-");
for (const dir of ["data", "oracle"])
  fs.cpSync(master + "/" + dir, out + "/" + dir, {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
  });
import { indexPlates } from "./entry_plates.mjs";
const manifest = JSON.parse(fs.readFileSync(out + "/data/manifest.json", "utf8"));
// Pattern masks and the shared steam atlas are global. Keep IC originals
// in the master, but route byte-identical plates through one runtime URL.
await encode(out + "/assets/");
manifest.bgs.ic = manifest.bgs.ic.filter((name: string) => {
  if (!/^(f\d{4}(_mask)?|湯煙)$/.test(name) || !manifest.bgs.root.includes(name)) return true;
  const plate = (bank: string) =>
    fs.readFileSync(out + "/assets/bgs/" + bank + "/" + name + ".png");
  return !plate("ic").equals(plate("root"));
});
manifest.entryPlates = await indexPlates(out, manifest);
write(out + "/data/manifest.json", JSON.stringify(manifest));
// The PC packages do not include an HTML edition of the separate CHM manual.
for (const page of [
  "index",
  "first",
  "game",
  "spec",
  "setup",
  "thanks",
  ...Array.from({ length: 8 }, (_, i) => "scenario" + (i + 1)),
]) {
  const content =
    page === "thanks"
      ? "原作 AQUAPLUS / Leaf。汉化人员名单请参阅本地中文手册。"
      : "点击或按空格继续阅读，按 Esc 打开菜单。存档保存在当前浏览器中。完整说明及附录请参阅安装目录中的手册。";
  write(
    out + "/manual/" + page + ".htm",
    '<meta charset="utf-8"><h1>WHITE ALBUM 2</h1><p>' + content + "</p>",
  );
}
const hashes = inventory(out);
write(out + "/inventory.json", JSON.stringify(hashes));
if (fs.existsSync("asset-pack")) fs.renameSync("asset-pack", out + "-previous");
fs.renameSync(out, "asset-pack");
fs.rmSync(out + "-previous", { recursive: true, force: true });
console.log("SHA-256 inventory", Object.keys(hashes).length);
