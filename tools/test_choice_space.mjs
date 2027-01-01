import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { beforeStop } from "./story_fixture.mjs";
import { previewFast } from "./preview_fast.mjs";

const server = process.env.BASE ? null : await previewFast(0);
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME, args:["--disable-audio-output"] });
  const errors = [];
  for (const focused of [false,true]) {
  const page = await browser.newPage({ reducedMotion:"reduce", serviceWorkers:"block" });
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.goto(process.env.BASE ?? server.resolvedUrls.local[0]);
    await page.getByRole("button",{name:"开始游戏",exact:true}).waitFor();
    await beforeStop(page);
    const rows = page.locator(".story-choices button:enabled");
    await page.keyboard.down("Space");
    await rows.first().waitFor();
    await page.waitForFunction(()=>window.__wa2.choices===3);
    const before = await page.evaluate(()=>localStorage.getItem("wa2.save.auto"));
    if (focused) {
      await page.keyboard.press("ArrowDown");
      assert(await rows.nth(1).evaluate(el=>document.activeElement===el));
      await page.keyboard.press("ArrowUp");
      assert(await rows.first().evaluate(el=>document.activeElement===el));
    } else assert(await page.evaluate(()=>!document.activeElement.closest(".story-choices")));
    for (let i=0;i<6;i++) await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    for (let i=0;i<6;i++) await page.keyboard.press("Space");
    assert(await page.evaluate(()=>["keydown","keyup"].every(type=>
      !document.activeElement.dispatchEvent(new KeyboardEvent(type,{
        key:"Unidentified",code:"Space",repeat:true,cancelable:true,bubbles:true
      })))));
    assert.equal(await rows.count(),3);
    assert.equal(await page.evaluate(()=>localStorage.getItem("wa2.save.auto")),before);
    await page.keyboard.press("Enter");
    await rows.first().waitFor({state:"detached"});
    await page.waitForFunction(()=>window.__wa2.choices===0 && window.__wa2.line);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("wa2.save.auto")).route.trail.value),1);
    console.log(focused?"Focused choice":"Unfocused choice","held and repeated Space blocked, Enter confirmed");
    await page.close();
  }
  const page = await browser.newPage({ reducedMotion:"reduce", serviceWorkers:"block" });
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.addInitScript(() => {
    const pad = window.pad = { connected:true, index:0, mapping:"standard", axes:[0,0],
      buttons:Array.from({length:16}, () => ({pressed:false})) };
    Object.defineProperty(navigator, "getGamepads", {value:() => [pad]});
  });
  await page.goto(process.env.BASE ?? server.resolvedUrls.local[0]);
  await beforeStop(page);
  const tap = button => page.evaluate(async button => {
    for (const pressed of [true,false]) {
      window.pad.buttons[button].pressed = pressed;
      await new Promise(requestAnimationFrame);
    }
  }, button);
  const rows = page.locator(".story-choices button:enabled");
  await tap(0);
  await rows.first().waitFor();
  for (let i=0;i<10;i++) await tap(0);
  assert.equal(await rows.count(),3);
  await tap(12);
  await page.waitForFunction(() => document.activeElement === document.querySelector(".story-choices button:enabled"));
  await tap(0);
  await rows.first().waitFor({state:"detached"});
  await page.waitForFunction(()=>window.__wa2.choices===0 && window.__wa2.line);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem("wa2.save.auto")).route.trail.value),1);
  console.log("Rapid gamepad confirm blocked, D-pad up focused first choice and confirm selected it");
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server?.close();
}
