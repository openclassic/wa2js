import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {chromium,firefox,webkit} from "playwright-core";
import {previewFast} from "./preview_fast.mjs";
import {newRoute} from "../src/engine/core/flow.ts";
import {cursorAt,isSave} from "../src/platforms/web/runtime.ts";
const server=process.env.BASE?null:await previewFast(0);
const base=process.env.BASE??server.resolvedUrls.local[0];
const chrome=process.env.CHROME??["C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome","/usr/bin/chromium"].find(existsSync);
const {ops}=JSON.parse(readFileSync("asset-pack/data/scenario/2003.json"));
const saves=Array.from({length:60},(_,i)=>{
  const idx=i===59?18:15;
  return {version:1,scene:"2003",scope:"root",idx,cursor:cursorAt(ops[idx]),route:newRoute(),
    label:"窗外吹来一阵清风。午后阳光照进屋里。".repeat(2),at:new Date(1730000000000+i*60000).toISOString(),
    note:"章节 "+(i+1),sprites:{},positions:{},filter:null,bg:null,bgStems:["b100700"]};
});
assert(saves.every(isSave));

async function check(engine) {
  const b=await engine.launch(engine===chromium?{executablePath:chrome}:{});
  const context=await b.newContext({viewport:{width:390,height:844},isMobile:engine!==firefox,
    locale:"zh-CN",reducedMotion:"reduce",hasTouch:true,serviceWorkers:"block"});
  const p=await context.newPage();
  p.setDefaultTimeout(7000);
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  await p.addInitScript(saves=>{
    saves.forEach((s,i)=>localStorage.setItem("wa2.save."+i,JSON.stringify(s)));
  },saves);
  const settle=async()=>{await p.waitForTimeout(250);};
  const resize=async(width,height)=>{await p.setViewportSize({width,height});await settle();};
  const row=i=>p.locator('.save-row[data-slot="'+i+'"]');
  const close=p.locator(".save-panel .close");
  const latest=p.locator(".save-row .primary.latest");
  const select=async page=>{
    await p.locator(".save-pages select").selectOption(String(page));
    await row(page*6).waitFor();
    await settle();
  };
  const verifyPage=async()=>{
    assert.equal(await p.locator(".save-row").count(),6);
    for(let i=0;i<6;i++){
      const card=row(i).locator(".primary");
      await card.scrollIntoViewIfNeeded();
      const [w,h,reachable]=await hit(card);
      assert(w>=44 && h>=44 && reachable,"slot "+(i+1)+" unreachable");
    }
  };
  const hit=locator=>locator.evaluate(e=>{
    const {x,y,width,height}=e.getBoundingClientRect();
    return [Math.round(width),Math.round(height),e.contains(document.elementFromPoint(x+width/2,y+height/2))];
  });
  const visible=()=>p.locator(".save-row [data-action=load]").evaluateAll(els=>els.filter(e=>{
    const {x,y,width,height}=e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(x+width/2,y+height/2));
  }).map(e=>Number(e.closest(".save-row").dataset.slot)+1));
  try {
    await p.goto(base);
    await p.getByRole("button",{name:"读档",exact:true}).first().tap();
    // Load opens on the page containing the latest save. The grid scrolls
    // vertically on phones, and the detail sheet is a separate modal.
    await latest.waitFor();await settle();
    const [w,h,visibleRecent]=await hit(latest);
    assert(w>=300 && h>=44 && visibleRecent);
    assert.equal(await latest.locator("b").innerText(),"存档 60 最近");
    assert(await latest.evaluate(el=>el===document.activeElement));
    await select(0);
    await verifyPage();
    const more=row(1).locator(".save-more");
    const sheet=p.getByRole("dialog",{name:"存档详情"});
    for(const name of ["备注","删除"]){
      await more.tap();
      await sheet.getByRole("button",{name,exact:true}).tap();
      await sheet.getByRole("button",{name:"取消",exact:true}).tap();
      await sheet.waitFor({state:"detached"});
    }
    await resize(844,390);
    await verifyPage();
    await resize(390,844);
    await p.evaluate(()=>localStorage.setItem("wa2.save.quick",localStorage.getItem("wa2.save.0")));
    await close.tap();
    await p.getByRole("button",{name:"读档",exact:true}).first().tap();
    await latest.waitFor();
    await select(0);
    await verifyPage();
    await resize(844,390);
    await verifyPage();
    await resize(390,844);
    await select(9);
    await row(56).evaluate(el=>el.scrollIntoView({block:"start"}));await settle();
    const before=await visible();
    const returnHit=await hit(close);
    await resize(844,390);
    const after=await visible();
    console.log(engine.name(),"portrait",before,"close",returnHit,"landscape",after,"close",await hit(close));
    assert(before.length && after.includes(before[0]),"lost slot on rotation");
    assert(returnHit[2] && (await hit(close))[2],"close not visible");
    await resize(390,844);
    assert((await visible()).includes(before[0]),"lost slot on return");
    await close.tap();
    await p.getByRole("button",{name:"读档",exact:true}).first().tap();
    await latest.tap();
    await p.waitForFunction(()=>window.__wa2?.scene==="2003" && window.__wa2.idx===18 && !!window.__wa2.line);
    assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem("wa2.save.59"))),saves[59]);
    const menu=async name=>{
      await p.getByRole("button",{name:"菜单",exact:true}).first().tap();
      await p.locator(".reading-menu").getByRole("button",{name,exact:true}).tap();
      await row(0).waitFor();
    };
    await menu("存档");
    assert.equal(await row(0).locator("[data-action=overwrite]").count(),1);
    await row(0).locator('[data-action="overwrite"]').tap();
    await sheet.getByRole("button",{name:"取消"}).tap();
    assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem("wa2.save.0"))),saves[0]);
    await close.tap();
    await p.locator(".reading-menu").getByRole("button",{name:"读档",exact:true}).tap();
    await latest.waitFor();
    const second=await p.context().newPage();
    await second.goto(base);
    const expectSlot=async n=>{
      await select(Math.floor((n-1)/6));
      await row(n-1).locator(".primary.latest").waitFor();
    };
    await second.evaluate(s=>localStorage.setItem("wa2.save.1",JSON.stringify(s)),saves[59]);
    await expectSlot(2);
    await second.evaluate(()=>localStorage.removeItem("wa2.save.1"));
    await expectSlot(60);
    await second.evaluate(()=>localStorage.removeItem("wa2.save.59"));
    await expectSlot(59);
    await second.evaluate(()=>{for(let i=0;i<60;i++) localStorage.removeItem("wa2.save."+i);});
    await latest.waitFor({state:"detached"});
    await second.evaluate(s=>localStorage.setItem("wa2.save.4",JSON.stringify(s)),saves[0]);
    await expectSlot(5);
    await second.close();
    await row(4).locator(".save-excerpt").scrollIntoViewIfNeeded();
    const rect=await row(4).locator(".save-excerpt").boundingBox();
    await p.touchscreen.tap(rect.x+rect.width/2,rect.y+rect.height/2);
    await sheet.getByRole("button",{name:"确认载入"}).tap();
    await p.waitForFunction(()=>window.__wa2?.idx===15 && !!window.__wa2.line);
    console.log(engine.name(),"one-tap recent load, overwrite guard, changing slots and full-row hit passed");
    assert.deepEqual(errors,[]);
  }finally{await b.close();}
}
try {
  for(const engine of (process.argv.includes("--all")?[chromium,firefox,webkit]:[chromium])) await check(engine);
}finally{await server?.close();}

