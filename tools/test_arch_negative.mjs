import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cwd = mkdtempSync(join(tmpdir(), "wa2-arch-"));
try {
  copyFileSync("tsconfig.portable.json", join(cwd, "tsconfig.portable.json"));
  for (const dir of ["engine", "platforms/web"]) mkdirSync(join(cwd, "src", dir), { recursive: true });
  const check = () => spawnSync(process.execPath, [resolve("tools/test_arch_boundaries.mjs")], { cwd, encoding: "utf8" });
  const engine = join(cwd, "src/engine/test.ts");
  const web = join(cwd, "src/platforms/web/test.ts");
  writeFileSync(web, "export const platform = 1;");
  writeFileSync(engine, "export const value = 1;");
  const valid = check();
  assert.equal(valid.status, 0, valid.stderr);
  const cases = [
    [engine, "document.title", /TS2584.*document/],
    [engine, 'import "vue"', /external import vue/],
    [engine, 'export * from "../platforms/web/test"', /external import ..\/platforms/],
    [web, 'import("../../views/vue/App.vue")', /UI import .*views/],
    [web, 'import "../../output/ui/GameView.vue"', /UI import .*output/],
  ];
  for (const [file, code, reason] of cases) {
    writeFileSync(engine, "export const value = 1;");
    writeFileSync(file, code);
    const result = check();
    assert.equal(result.status, 1, code);
    assert.match(result.stderr, reason);
  }
  console.log(`Architecture negative checks passed (1 control, ${cases.length} rejected)`);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
