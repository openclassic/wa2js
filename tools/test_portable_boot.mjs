import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/engine/index.ts"], bundle: true, platform: "neutral", target: "es2022",
  format: "iife", globalName: "engine", write: false,
});
const read = path => readFileSync("public/data/" + path, "utf8");
const lines = await runInNewContext(outputFiles[0].text + `
  (async () => {
    if (typeof document !== "undefined" || typeof window !== "undefined" || typeof structuredClone !== "undefined")
      throw new Error("Unexpected host APIs");
    const game = new engine.GameSession({
      manifest: JSON.parse(manifest),
      loadScene: id => ({id, txt, program: JSON.parse(program)}),
    });
    game.dispatch({type:"reducedMotion", enabled:true});
    await game.start("1001");
    game.dispatch({type:"movieEnded"});
    const first = game.getSnapshot();
    game.dispatch(engine.gamepadAction(game, "confirm"));
    return [first.idx, first.line.text, game.runner.idx, game.line.text];
  })()
`, { manifest: read("manifest.json"), txt: read("scripts/root/1001.txt"), program: read("scenario/1001.json") });
assert.deepEqual([...lines], [12, "「啊…」", 15, "终于，还是下起来了。"]);
console.log("Portable boot passed (1001/12 -> 1001/15, 2 lines)");
