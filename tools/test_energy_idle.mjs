import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { previewFast } from "./preview_fast.mjs";

const server = process.env.BASE ? null : await previewFast(0);
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROME,args:["--disable-audio-output"]});
  const page = await browser.newPage({viewport:{width:1280,height:720},reducedMotion:"no-preference",serviceWorkers:"block"});
  const errors = [];
  page.on("pageerror", error => {errors.push(error.message); console.error(error.message)});
  page.setDefaultTimeout(20000);
  await page.addInitScript(() => {
    const counts = window.counts = {raf:0,paint:0,pads:0};
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = fn => request(now => { counts.raf++; fn(now); });
    const pads = navigator.getGamepads.bind(navigator);
    navigator.getGamepads = () => { counts.pads++; return pads(); };
    const proto = CanvasRenderingContext2D.prototype;
    for (const name of ["drawImage","putImageData","clearRect","fillRect"]) {
      const draw = proto[name];
      proto[name] = function(...args) {
        if (this.canvas.matches(".stage > canvas")) counts.paint++;
        return draw.apply(this,args);
      };
    }
  });
  // No Playwright frame polling during a sample. Count even non-engine rAFs.
  async function idle(label, ms) {
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => window.counts);
    assert(before.raf && before.paint && before.pads, "counter hooks must observe startup");
    await page.waitForTimeout(ms);
    const after = await page.evaluate(() => window.counts);
    const delta = Object.fromEntries(Object.keys(after).map(k=>[k,after[k]-before[k]]));
    console.log(label, ms, delta);
    assert.deepEqual(delta,{raf:0,paint:0,pads:0});
  }
  await page.goto((process.env.BASE ?? server.resolvedUrls.local[0])+"#scene=2003");
  await page.waitForFunction(() => window.__wa2?.line && !window.__wa2.bgFading &&
    document.querySelector(".dialogue.revealed .dialogue-cue[data-page]") &&
    Number(getComputedStyle(document.querySelector(".window-plate")).opacity) === 1);
  await idle("static ADV",3000);
  const advance = async input => {
    const before = await page.evaluate(() => [window.__wa2.idx,window.__wa2.line]);
    await input();
    await page.waitForFunction(([idx,line]) => window.__wa2.idx!==idx && window.__wa2.line && window.__wa2.line!==line,
      before,{timeout:1000,polling:10});
    console.log("advanced",before[0],await page.evaluate(()=>window.__wa2.idx));
  };
  await advance(()=>page.keyboard.press("Space"));
  await page.keyboard.press("Escape");
  await page.locator(".overlay,dialog[open]").first().waitFor();
  await idle("modal",1000);
  await page.keyboard.press("Escape");
  await page.locator(".dialogue.revealed").waitFor();
  await idle("resumed",500);
  await advance(()=>page.mouse.click(610,340));
  // Keep Chromium delivering frames so browser throttling cannot mask a leak.
  await page.evaluate(() => {
    Object.defineProperty(document,"hidden",{configurable:true,value:true});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await idle("hidden",1000);
  assert.equal(await page.evaluate(()=>window.__wa2.audioState.ctx),"suspended");
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.locator(".dialogue.revealed").waitFor();
  await page.waitForFunction(()=>window.__wa2.audioState.ctx==="running");
  const voice = await page.evaluate(()=>{
    const url=window.__wa2.voice;
    window.__wa2Audio.stopAll();
    return url;
  });
  assert(voice);
  await page.waitForFunction(()=>window.__wa2.audioState.ctx==="suspended");
  await page.evaluate(url=>window.__wa2Audio.playVoice(url),voice);
  await page.waitForFunction(()=>window.__wa2.audioState.ctx==="running" &&
    window.__wa2.audioState.active.some(c=>c.key==="voice0" && c.scheduled));
  await page.evaluate(()=>window.__wa2Audio.stopAll());
  const idx = await page.evaluate(()=>window.__wa2.idx);
  await page.keyboard.press("a");
  await idle("auto countdown",400);
  await page.waitForFunction(i=>window.__wa2.idx!==i,idx,{timeout:4000,polling:20});
  assert.deepEqual(errors,[]);
  console.log("Audio suspension, resume and timed auto advance passed");
} finally {
  await browser?.close();
  await server?.close();
}
