import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const cwd = mkdtempSync(join(tmpdir(), "wa2-arch-"));
try {
  copyFileSync("tsconfig.portable.json", join(cwd, "tsconfig.portable.json"));
  for (const dir of ["views/vue/components/nested","engine/media","engine/render", "platforms/web/renderer"]) mkdirSync(join(cwd, "src", dir), { recursive: true });
  const check = () => spawnSync(process.execPath, [resolve("tools/test_arch_boundaries.mjs")], { cwd, encoding: "utf8" });
  const engine = join(cwd, "src/engine/test.ts");
  const web = join(cwd, "src/platforms/web/test.ts");
  writeFileSync(web, "export const platform = 1;");
  writeFileSync(engine, "export const value = 1;");
  const component=join(cwd,"src/views/vue/components/nested/Test.vue");
  const control='<script setup lang="ts">import type {PlayVM} from "@/engine/vm/play";import {usePlaySurface} from "../../bridge/usePlaySurface";</script>';
  writeFileSync(component,control);
  const valid = check();
  assert.equal(valid.status, 0, valid.stderr);
  const render = join(cwd, "src/engine/render/scene.ts");
  const renderer = join(cwd, "src/platforms/web/renderer/stage.ts");
  const media = join(cwd,"src/engine/media/test.ts");
  for(const old of ["core","input","output"]){
    const dir=join(cwd,"src",old);
    mkdirSync(dir);
    const result=check();
    assert.equal(result.status,1);
    assert.match(result.stderr,/Legacy directory/);
    rmSync(dir,{recursive:true});
  }
  const root=join(cwd,"src/views/vue/App.vue");
  const cases = [
    [root,'<script setup>import "../../platforms/web/runtime"</script>',/component dependency/],
    [root,'<script>import type {SaveBlob} from "../../engine/core/save"</script>',/component dependency/],
    [root,'<script setup>canvas.getContext("2d")</script>',/component service/],
    [web,'import type {T} from "@/views/vue/bridge/app"',/UI import/],
    ...["platforms/web/storage","platforms/web/audio/audio","platforms/web/renderer/canvasStage","engine/core/session","engine/persistence/index","engine/media/videoPolicy","engine/render/stageState"].map(path=>[component,'<script setup lang="ts">import type {T} from "../../../../'+path+'"</script>',/component dependency/]),
    [component,'<script>import("@/platforms/web/runtime")</script>',/component dependency/],
    [component,'<script setup>import {value} from "/src/engine/vm/play"</script>',/component dependency/],
    [media, 'import "../persistence/gallery.ts"', /media dependency/],
    [media, 'export * from "../render/cards.ts"', /media dependency/],
    [media, 'import "../../platforms/web/test.ts"', /external import/],
    [media, 'import "vue"', /external import/],
    [renderer, 'import "../runtime"', /renderer persistence/],
    [renderer, 'import "../runtime.ts"', /renderer persistence/],
    [renderer, 'import "../storage"', /renderer persistence/],
    [renderer, 'import "../storage/thumbnails"', /renderer persistence/],
    [renderer, 'import "../../../engine/persistence/gallery.ts"', /renderer persistence/],
    [render, 'export * from "../persistence/gallery.ts"', /render dependency/],
    [render, 'import "../app/media.ts"', /render dependency/],
    [engine, "document.title", /TS2584.*document/],
    [engine, 'import "vue"', /external import vue/],
    [engine, 'export * from "../platforms/web/test"', /external import ..\/platforms/],
    [web, 'import("../../views/vue/App.vue")', /UI import .*views/],
    [web, 'import "../../output/ui/GameView.vue"', /UI import .*output/],
  ];
  for (const [file, code, reason] of cases) {
    writeFileSync(root,control.replace("../../bridge","./bridge"));
    writeFileSync(component,control);
    writeFileSync(web, "");
    writeFileSync(media, "");
    writeFileSync(render, "");
    writeFileSync(renderer, "");
    writeFileSync(engine, "export const value = 1;");
    writeFileSync(file, code);
    const result = check();
    assert.equal(result.status, 1, code);
    assert.match(result.stderr, reason);
  }
  console.log(`Architecture negative checks passed (1 control, ${cases.length+3} rejected)`);
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
