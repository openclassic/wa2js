import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test } from "vite-plus/test";
import { readChm } from "../../tools/byog/chm.ts";
import { extractManual, optimizeManual } from "../../tools/byog/manual.ts";
import { inventory } from "../../tools/byog/inventory.ts";

test("an installation without CHM has help at every viewer URL", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manual-"));
  try {
    extractManual(dir, dir);
    await optimizeManual(dir, dir, false);
    expect(Object.keys(inventory(dir))).toHaveLength(14);
    expect(fs.readFileSync(path.join(dir, "manual/first.htm"), "utf8")).toContain("未找到中文手册");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("rejects invalid CHM headers", () => {
  expect(() => readChm(Buffer.alloc(96))).toThrow(/ITSF/);
});

const source = "work/source/WhiteAlbum2/补丁/白色相簿2中文手册.chm";
test.skipIf(!fs.existsSync(source) || spawnSync("7z", ["i"]).status !== 0)(
  "all manual pages and images match independent 7-Zip extraction",
  async () => {
    const files = readChm(fs.readFileSync(source));
    expect(files.size).toBe(23);
    for (const [file, bytes] of files) {
      const { stdout: original } = await promisify(execFile)("7z", ["x", "-so", source, file], {
        encoding: "buffer",
      });
      expect(bytes.equals(original), file).toBe(true);
    }
  },
);

test.skipIf(!fs.existsSync(source))(
  "renamed CHM keeps images and converts GBK in lossless mode",
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manual-"));
    try {
      const out = path.join(dir, "pack");
      fs.copyFileSync(source, path.join(dir, "renamed.CHM"));
      extractManual(dir, dir);
      await optimizeManual(dir, out, true);
      expect(Object.keys(inventory(out))).toHaveLength(23);
      expect(fs.readFileSync(path.join(out, "manual/menu.htm"), "utf8")).toContain("image/Logo.gif");
      expect(fs.readFileSync(path.join(out, "manual/first.htm"), "utf8")).toContain("本作概况");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);
