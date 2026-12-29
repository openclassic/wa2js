import assert from "node:assert/strict";
import { readFileSync,existsSync } from "node:fs";
import { chromium, firefox } from "playwright-core";
import { previewFast } from "./preview_fast.mjs";
import { PAGE_COUNT,PAGE_SIZE } from "../src/platforms/web/runtime.ts";

const server=process.env.BASE?null:await previewFast(0);
const base=process.env.BASE ?? server.resolvedUrls.local[0];
const browser=await chromium.launch({executablePath:process.env.CHROME??[
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/chromium","/usr/bin/google-chrome"].find(existsSync)});
const errors=[];
const page=async(engine=browser)=>{
  const p=await engine.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:engine===browser,locale:"zh-CN",
    reducedMotion:"reduce",serviceWorkers:"block"});
  p.setDefaultTimeout(12000);
  p.on("pageerror",e=>errors.push(e.message));
  return p;
};
const tap=(p,name)=>p.getByRole("button",{name,exact:true}).first().tap();
const last=PAGE_COUNT*PAGE_SIZE-1;
const select=(p,n)=>p.getByRole("combobox",{name:"存档页"}).selectOption(String(n));
const row=(p,slot=last)=>p.locator('[data-slot="'+slot+'"]');
const read=(p,slot=last)=>p.evaluate(n=>JSON.parse(localStorage.getItem("wa2.save."+n)),slot);
const note="终章之前 · 第 2 周目 · "+"长备注".repeat(10);
const focused=(p,text)=>p.waitForFunction(text=>{
  const active=document.activeElement;
  return active?.innerText===text || active?.getAttribute("aria-label")===text;
},text);

async function more(p,name){
  await row(p).locator(".save-more").tap();
  await tap(p,name);
}
const focusedSlot=p=>p.waitForFunction(slot=>document.activeElement?.matches('[data-slot="'+slot+'"] .primary'),last);

async function paging(p) {
  const pager=p.getByRole("combobox",{name:"存档页"});
  await tap(p,"下一页");
  assert.equal(await row(p,PAGE_SIZE).count(),1);
  await pager.focus();
  for(const [key,index] of [["PageDown",2],["PageDown",3],["PageUp",2]]) {
    await p.keyboard.press(key);
    assert.equal(await pager.inputValue(),String(index));
  }
  await select(p,1);
  await tap(p,"上一页");
  await focused(p,"存档页");
  await select(p,PAGE_COUNT-2);
  await tap(p,"下一页");
  await focused(p,"存档页");
  assert.equal(await pager.inputValue(),String(PAGE_COUNT-1));
}

async function verify(p){
  for (const [width,height] of [[196,422],[240,320],[320,160],[320,568],[568,320],[390,844],[844,390],[1366,768]]){
    await p.setViewportSize({width,height});
    const errors=await p.locator(".save-library").evaluate(root=>{
      const modal=root.querySelector("dialog[open]");
      const panel=modal??root.closest(".panel");
      if(modal)root=modal;
      const problems=[];
      for (const box of [panel,root,...root.querySelectorAll(".save-tabs,.save-row,.save-actions,.save-confirm,.save-edit")])
        if (box.scrollWidth-box.clientWidth>1 && getComputedStyle(box).overflowX!=="auto")problems.push([box.className,box.scrollWidth-box.clientWidth]);
      for (const button of root.querySelectorAll("button,select,input:not([hidden])")){
        if(button.closest("details:not([open]) > :not(summary)"))continue;
        button.scrollIntoView({block:"center",inline:"nearest"});
        const r=button.getBoundingClientRect();
        if(!r.height)continue;
        const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        if(!button.contains(hit) || r.left<-.5 || r.right>innerWidth+.5 || r.height<43.5 || r.width<43.5 ||
          (button.tagName==="BUTTON" && button.scrollWidth>button.clientWidth+1))
          problems.push([button.innerText,r.left,r.right,r.height,r.width]);
      }
      return problems;
    });
    assert.deepEqual(errors,[],width+"x"+height);
  }
  await p.setViewportSize({width:320,height:568});
}
async function enlarged() {
  const engine=await firefox.launch({firefoxUserPrefs:{
    "font.minimum-size.zh-CN":32,"font.minimum-size.x-western":32,
    "font.size.variable.zh-CN":32,"font.size.variable.x-western":32,
  }});
  try {
    const p=await page(engine);
    await p.goto(base+"#scene=2003");
    await p.waitForFunction(()=>!!window.__wa2?.line);
    await tap(p,"菜单");
    await tap(p,"存档");
    await paging(p);
    await row(p).locator(".primary").tap();
    await more(p,"备注");
    await focused(p,"存档备注");
    await p.getByLabel("存档备注").fill("长".repeat(48));
    await verify(p);
    await p.keyboard.press("Enter");
    await focusedSlot(p);
    // Firefox may report the author's 15px via getComputedStyle even while
    // its minimum-font setting actually renders each CJK glyph at 32px.
    assert(await row(p).locator(".save-note").evaluate(el=>{
      const range=document.createRange();
      range.setStart(el.firstChild,0);
      range.setEnd(el.firstChild,1);
      return range.getBoundingClientRect().width>=31.5 && getComputedStyle(document.body).fontSize==="32px";
    }));
    await verify(p);
    await p.setViewportSize({width:568,height:320});
    await row(p).locator(".primary").tap();
    await focused(p,"取消");
    await tap(p,"确认覆盖");
    await focusedSlot(p);
    await p.keyboard.press("Tab");
    await focused(p,"存档 60 更多");
    await more(p,"删除");
    await verify(p);
    await p.keyboard.press("Escape");
    await focusedSlot(p);
    await tap(p,"关闭");
    await tap(p,"回到标题");
    await tap(p,"读档");
    await select(p,PAGE_COUNT-1);
    await verify(p);
    await row(p).locator(".primary").tap();
    await p.waitForFunction(()=>window.__wa2?.scene==="2003");
  } finally {await engine.close();}
}
try {
  const p=await page();
  await p.goto(base+"#scene=2003");
  await p.waitForFunction(()=>!!window.__wa2?.line);
  await tap(p,"菜单");
  await tap(p,"存档");
  await paging(p);
  await row(p).locator(".primary").tap();
  const before=await read(p);
  assert.equal(before.scene,"2003");
  await more(p,"备注");
  await p.getByLabel("存档备注").fill(note);
  await verify(p);
  await p.keyboard.press("Enter");
  await focusedSlot(p);
  assert.equal((await read(p)).note,note);
  assert.equal((await read(p)).at,before.at);
  await verify(p);
  await more(p,"删除");
  await verify(p);
  await p.keyboard.press("Escape");
  await focusedSlot(p);
  assert.equal((await read(p)).note,note);
  await row(p).locator(".primary").tap();
  await tap(p,"确认覆盖");
  await focusedSlot(p);
  assert.equal((await read(p)).note,note);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem("wa2.checkpoints"))[0].note),note);
  await more(p,"删除");
  await tap(p,"确认删除");
  assert.equal(await read(p),null);
  await tap(p,"撤销删除");
  await focusedSlot(p);
  assert.equal((await read(p)).note,note);
  await more(p,"删除");
  await tap(p,"确认删除");
  await row(p).locator(".primary").tap();
  const occupied=await read(p);
  await p.reload();
  await p.waitForFunction(()=>!!window.__wa2?.line);
  await tap(p,"菜单");
  await tap(p,"回到标题");
  await tap(p,"读档");
  await tap(p,"导入与备份");
  await p.locator(".profile-transfer summary").tap();
  const download=p.waitForEvent("download");
  await tap(p,"导出全部进度");
  const data=readFileSync(await (await download).path());
  const handset=await page();
  await handset.goto(base);
  await tap(handset,"读档");
  await tap(handset,"导入与备份");
  await handset.locator(".profile-transfer summary").tap();
  await handset.locator('.profile-transfer input[type="file"]').setInputFiles({
    name:"progress.json",mimeType:"application/json",buffer:data});
  await handset.locator(".profile-preview").getByText(/最近删除 1/).waitFor();
  const reload=handset.waitForEvent("load");
  await tap(handset,"确认替换全部进度");
  await reload;
  await tap(handset,"读档");
  await handset.getByRole("button",{name:/最近删除/}).tap();
  await verify(handset);
  await handset.locator(".save-row .primary").first().tap();
  assert.equal((await read(handset,0)).note,note);
  assert.deepEqual(await read(handset),occupied);
  await row(handset,0).locator(".primary").tap();
  await handset.waitForFunction(idx=>window.__wa2?.idx===idx,before.idx);
  if(!process.argv.includes("--chromium"))await enlarged();
  assert.deepEqual(errors,[]);
  console.log("Manual saves: slot 60, notes, overwrite, undo, transfer, focus and 8 sizes passed");
} finally {
  await browser.close();
  server?.httpServer.close();
}
