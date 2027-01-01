import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/engine/index.ts"], bundle: true, platform: "neutral", target: "es2022",
  format: "iife", globalName: "engine", write: false,
});
const read = path => readFileSync("asset-pack/data/" + path, "utf8");
const lines = await runInNewContext(outputFiles[0].text + `
  (async () => {
    if (typeof document !== "undefined" || typeof window !== "undefined" || typeof structuredClone !== "undefined")
      throw new Error("Unexpected host APIs");
    function memory() {
      const data = new Map();
      return {get:key=>data.get(key)??null, set:(key,v)=>data.set(key,v), remove:key=>data.delete(key), keys:()=>[...data.keys()]};
    }
    const db=engine.createPersistence({
      durable:memory(),tab:memory(),changed(){},now:()=>"2026-01-01T00:00:00.000Z",randomBytes:n=>new Uint8Array(n)
    },()=>({readProgram:async()=>JSON.parse(program),readScript:async()=>txt,cancel(){}}));
    const catalog=JSON.parse(manifest);
    const play=engine.sessionProgress(db,catalog);
    const game = new engine.GameSession({
      ...play.ports,manifest:catalog,
      loadScene: id => ({id, txt, program: JSON.parse(program)}),
    });
    game.dispatch({type:"reducedMotion", enabled:true});
    await game.start("1001");
    game.dispatch({type:"movieEnded"});
    const first = game.getSnapshot();
    game.dispatch(engine.gamepadAction(game, "confirm"));
    if(db.readAuto()?.idx!==15)throw new Error("Autosave missing");
    const raw=await db.backupProfile(["1001"]);
    (await db.previewProfile(raw,["1001"])).restore();
    if(db.readAuto()?.idx!==15)throw new Error("Restore missing");
    play.dispose();
    return [first.idx, first.line.text, game.runner.idx, game.line.text];
  })()
`, { manifest: read("manifest.json"), txt: read("scripts/root/1001.txt"), program: read("scenario/1001.json") });
assert.deepEqual([...lines], [12, "「啊…」", 15, "终于，还是下起来了。"]);
console.log("Portable boot passed (1001/12 -> 1001/15, 2 lines)");

// Bundle the same reference journey as the Node contract. Only scenario data
// crosses the realm boundary, with no host functions or Web shims.
const files = Object.fromEntries(["manifest.json",...["1001","2004"].flatMap(id=>[
  "scripts/root/"+id+".txt","scenario/"+id+".json",
])].map(path=>[path,read(path)]));
const reference=await build({
 entryPoints:["tests/portable/referenceHost.ts"], bundle:true, platform:"neutral",target:"es2022",
 format:"iife",globalName:"reference",write:false,metafile:true,
});
assert(!Object.keys(reference.metafile.inputs).some(path=>/platforms|views|node_modules/.test(path)));
const result=await runInNewContext(reference.outputFiles[0].text+`
  if ([typeof document,typeof window,typeof structuredClone,typeof AbortController,typeof OffscreenCanvas].some(t=>t!=="undefined"))
    throw new Error("Unexpected host APIs");
  reference.journey(path=>{if(!files[path])throw new Error(path);return files[path]})
`,{files});
assert.equal(result.save.idx,15);
assert(result.frames.length>0 && result.models.some(m=>m.replay));
console.log("Portable createApp journey passed ("+result.frames.length+" render plans, "+result.models.length+" snapshots)");
