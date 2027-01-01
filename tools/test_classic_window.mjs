import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium, firefox } from "playwright-core";
import { newRoute } from "../src/engine/core/flow.ts";
import { mediaUrl } from "./media_fixture.mjs";
import { previewFast } from "./preview_fast.mjs";

const server=process.env.BASE?null:await previewFast(0);
const base=process.env.BASE??server.resolvedUrls.local[0];
const plates=["00001","00000"].map(id=>mediaUrl(base,"assets/bgs/root/sys_"+id+".png"));
const errors=[];
const desktop=[[1280,720],[1280,800],[1920,1080],[2560,1080],[960,600]];
const sizes=[[196,422],[240,320],[320,160],[320,568],[390,844],[568,320],[844,390],[768,1024],[1280,720]];
const approx=(actual,expected,tolerance=.08)=>assert(Math.abs(actual-expected)<=tolerance,actual+" vs "+expected);
const button=(p,name)=>p.getByRole("button",{name,exact:true}).last();
const resize=async (p,[width,height])=>{
  await p.setViewportSize({width,height});
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
};
const page=async browser=>{
  const p=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:"reduce",
    isMobile:browser.browserType()===chromium,hasTouch:true,locale:"zh-CN",serviceWorkers:"block"});
  p.setDefaultTimeout(15000);
  p.on("pageerror",e=>errors.push(e.message));
  return p;
};

async function plateStyle(el,level) {
  const style=await el.evaluate(el=>{
    const field=el.querySelector(".snow-field")
    return [getComputedStyle(field,"::after").backgroundImage+getComputedStyle(field,"::before").backgroundImage,Number(getComputedStyle(field).opacity)]
  })
  for(const url of plates) assert(style[0].includes(url),url);
  approx(style[1],level/100,.00001)
}

async function geometry(p) {
  for(const size of desktop) {
    await resize(p,size);
    const [w,h]=size;
    const k=Math.min(w/1280,h/720);
    const rect=await p.locator(".dialogue .window-plate").boundingBox();
    const text=await p.locator(".dialogue-body").boundingBox();
    approx(rect.x,(w-1280*k)/2+16*k);
    const height=208*k;
    approx(rect.y,h-(h-720*k)/2-Math.max(16*k,44-.14*height)-height);
    approx(rect.width,1248*k);
    approx(rect.height,height);
    approx(text.x,rect.x+.21*rect.width);
    approx(text.y,rect.y+.24*height);
  }
}

async function preferences(browser) {
  const p=await page(browser);
  const loaded=new Set();
  p.on("response",r=>{if (r.ok() && plates.includes(r.url())) loaded.add(r.url());});
  await p.goto(base+"#scene=2003");
  await p.waitForSelector(".dialogue.revealed");
  const original=await p.evaluate(()=>window.__wa2.idx);
  const open=async()=>{
    if (await p.locator(".toolbar-toggle").isVisible()) await p.locator(".toolbar-toggle").tap();
    await button(p,"菜单").tap();
    await button(p,"设定").tap();
  };
  const close=async()=>{
    await button(p,"关闭").tap();
    await p.keyboard.press("Escape");
    // Closing the last overlay retires a same-document history entry.
    // Wait for the browser to finish that traversal before forcing reload.
    await p.waitForFunction(()=>!history.state?.__wa2Back && !document.querySelector(".overlay"));
  };
  const plate=p.locator(".app > .stage .dialogue .window-plate");
  const preview=p.locator(".replica .window-plate");
  await open();
  assert.equal(await button(p,"现代").count(),0);
  const alpha=p.getByRole("slider",{name:"不透明度"});
  for (const [key,level] of [[null,90],["Home",40],["End",100],["ArrowLeft",95],["ArrowLeft",90]]) {
    if (key) await alpha.press(key);
    await plateStyle(plate,level);
    await plateStyle(preview,level);
  }
  await close();
  assert.equal(await p.evaluate(()=>window.__wa2.idx),original);
  assert.equal(loaded.size,2);
  await p.reload();
  await p.waitForSelector(".dialogue.revealed");
  await geometry(p);
  await open();
  await button(p,"恢复本页默认").tap(); await button(p,"确认恢复").tap();
  assert.equal(await p.locator(".classic-window").count(),0);
  await close();
  await p.evaluate(()=>localStorage.setItem("wa2.settings",JSON.stringify({windowStyle:"invalid"})));
  await p.reload();
  await p.waitForSelector(".dialogue.revealed");
  assert.equal(await p.locator(".classic-window").count(),0);
  console.log("Classic artwork, opacity, preview, reset and geometry passed",desktop.length,"viewports");
}

async function enlarged(browser) {
  const p=await page(browser);
  await p.goto(base);
  await p.evaluate(()=>localStorage.setItem("wa2.settings",JSON.stringify({
    windowStyle:"classic",textSize:150,lineSpacing:150,fontFamily:"serif",
  })));
  for(const scene of ["2003","5000"]) {
    await p.goto(base+"?classic="+scene+"#scene="+scene);
    await p.waitForSelector(".dialogue.revealed");
    for(const size of sizes) {
      await resize(p,size);
      const actual=await p.locator(".dialogue").evaluate(article=>{
        const rect=article.querySelector(".window-plate").getBoundingClientRect();
        const color=getComputedStyle(article.querySelector(".snow-field")).opacity;
        const text=article.querySelector(".dialogue-body");
        const issues=[];
        for(const el of article.querySelectorAll(".dialogue-body,.dialogue-replay")) {
          const r=el.getBoundingClientRect();
          if (r.left<-.5 || r.right>innerWidth+.5 || r.bottom>innerHeight+.5 ||
              !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) issues.push(el.className);
        }
        if(text.clientHeight<parseFloat(getComputedStyle(text).fontSize)-1 || text.scrollWidth>text.clientWidth+1)
          issues.push("text clipped");
        return {issues,box:[rect.left,rect.top,rect.width,rect.height],color};
      });
      assert.deepEqual(actual.issues,[],scene+" "+size.join("x"));
      if (scene==="5000") {
        assert.deepEqual(actual.box,[0,0,...size]);
        approx(Number(actual.color),.09,.00001);
      } else await plateStyle(p.locator(".dialogue .window-plate"),90);
    }
  }
  console.log(browser.browserType().name(),"large text, touch targets and full novel plate passed",sizes.length,"sizes");
}
async function enlargedAdvScaling(browser) {
  const p=await page(browser);
  const tokens=readFileSync("asset-pack/data/scripts/root/1002.txt","utf8").split(",");
  const ops=JSON.parse(readFileSync("asset-pack/data/scenario/1002.json","utf8")).ops;
  const idx=ops.findIndex(o=>o.t==="line" && tokens[o.token].includes("自治权"));
  assert.equal(idx,399);
  await p.goto(base);
  await p.evaluate(blob=>localStorage.setItem("wa2.save.auto",JSON.stringify(blob)),{
    scene:"1002",scope:"root",idx,cursor:{kind:"line",token:ops[idx].token},
    route:newRoute(),sprites:{},bg:null,filter:null,at:"",label:"",
  });
  const measure=()=>p.evaluate(()=>{
    const dlg=document.querySelector(".dialogue");
    const plate=dlg.querySelector(".window-plate").getBoundingClientRect();
    const body=dlg.querySelector(".dialogue-body");
    const text=body.getBoundingClientRect();
    const lh=parseFloat(getComputedStyle(body).lineHeight);
    const range=document.createRange();
    const walker=document.createTreeWalker(body.firstElementChild,NodeFilter.SHOW_TEXT);
    const ys=[];
    for (let n=walker.nextNode(); n; n=walker.nextNode()) {
      if (!n.nodeValue || n.parentElement?.closest(".pending-text")) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width>0 && !ys.some(y=>Math.abs(y-r.top)<lh*.4)) ys.push(r.top);
      }
    }
    const overlaps=(a,b)=>a && b && a.width>0 && b.width>0 &&
      a.left<b.right-.5 && b.left<a.right-.5 && a.top<b.bottom-.5 && b.top<a.bottom-.5;
    const issues=[];
    for (const sel of [".topbar",".dialogue-cue",".dialogue-replay"]) {
      if (overlaps(text,document.querySelector(sel)?.getBoundingClientRect())) issues.push(sel);
    }
    return {
      plate:{x:plate.x,y:plate.y,width:plate.width,height:plate.height},
      text:{x:text.x,y:text.y},
      enlarged:!!dlg.closest("[data-enlarged]"),
      overflow:body.scrollHeight-body.clientHeight,
      hasMore:dlg.classList.contains("has-more"),
      scrollable:dlg.classList.contains("scrollable"),
      visualLines:ys.length,
      issues,
    };
  });
  for (const textSize of [100,105,110,115,120,125,130,135,140,145,150]) {
    await p.evaluate(s=>localStorage.setItem("wa2.settings",JSON.stringify(s)),{textSize,lineSpacing:100});
    await p.goto(base+"?adv-scale="+textSize);
    await p.getByRole("button",{name:/自动档/}).click();
    await p.waitForSelector(".dialogue.revealed");
    const m=await measure();
    if (textSize===100) {
      approx(m.plate.height,208);
      approx(m.text.x,m.plate.x+.21*m.plate.width);
      approx(m.text.y,m.plate.y+.24*208);
    }
    assert.equal(m.enlarged,textSize>100);
    assert(m.overflow<=1,`1002#399 overflow at ${textSize}%: ${m.overflow}`);
    assert.equal(m.hasMore,false,`1002#399 has-more at ${textSize}%`);
    assert.equal(m.visualLines,3,`1002#399 visual lines at ${textSize}%: ${m.visualLines}`);
    assert.deepEqual(m.issues,[],`1002#399 overlap at ${textSize}%`);
  }
  // Same-page resize round-trip at 150%: 1280x720 -> 960x600 (overflows) -> 1280x720 (recovers cleanly).
  await resize(p,[960,600]);
  const narrow=await measure();
  assert.equal(narrow.scrollable,true,"expected 960x600 at 150% to become scrollable");
  await resize(p,[1280,720]);
  const restored=await measure();
  assert.equal(restored.hasMore,false,"1002#399 stuck has-more after 960x600 -> 1280x720");
  assert.equal(restored.scrollable,false,"1002#399 stuck scrollable after 960x600 -> 1280x720");
  assert.equal(restored.visualLines,3,"1002#399 lines after round-trip");
  // Voiced line (.dialogue-replay visible) clearance at 100% and 150%.
  for (const textSize of [100,150]) {
    await p.evaluate(s=>localStorage.setItem("wa2.settings",JSON.stringify(s)),{textSize,lineSpacing:100});
    await p.goto(base+"?replay-check="+textSize+"#scene=2003");
    await p.locator(".dialogue.revealed .dialogue-replay").waitFor();
    const check=await p.evaluate(()=>{
      const replay=document.querySelector(".dialogue-replay");
      const r=replay.getBoundingClientRect();
      const overlaps=(a,b)=>a && b && a.width>0 && b.width>0 &&
        a.left<b.right-.5 && b.left<a.right-.5 && a.top<b.bottom-.5 && b.top<a.bottom-.5;
      const issues=[];
      if (r.width<44 || r.height<44) issues.push("replay-small");
      if (!replay.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) issues.push("replay-occluded");
      for (const sel of [".dialogue-body",".dialogue-speaker",".topbar",".dialogue-cue"]) {
        if (overlaps(r,document.querySelector(sel)?.getBoundingClientRect())) issues.push("replay-"+sel);
      }
      return issues;
    });
    assert.deepEqual(check,[],`2003 replay clearance at ${textSize}%`);
  }
  // Portrait 360x800 at default 100% preserves exact original scrollbar-gutter and .4em padding.
  await p.evaluate(s=>localStorage.setItem("wa2.settings",JSON.stringify(s)),{textSize:100,lineSpacing:100});
  await resize(p,[360,800]);
  await p.goto(base+"?portrait-default=1#scene=2003");
  await p.waitForSelector(".stage[data-layout=portrait] .dialogue.revealed");
  const portrait=await p.evaluate(()=>{
    const layer=document.querySelector(".reading-layer");
    const body=document.querySelector(".dialogue-body");
    const bStyle=getComputedStyle(body);
    const hStyle=getComputedStyle(body.firstElementChild);
    return {
      enlarged:layer.hasAttribute("data-enlarged"),
      gutter:bStyle.scrollbarGutter,
      padEnd:parseFloat(hStyle.paddingInlineEnd),
      expectedPad:.4*parseFloat(bStyle.fontSize),
    };
  });
  assert.equal(portrait.enlarged,false,"portrait 100% must not set data-enlarged");
  assert.equal(portrait.gutter,"stable","portrait 100% must preserve scrollbar-gutter: stable");
  approx(portrait.padEnd,portrait.expectedPad,.05);
  await p.close();
  console.log("Enlarged ADV scaling, round-trip resize, replay clearance and portrait 100% passed");
}

try {
  const chrome=await chromium.launch({executablePath:process.env.CHROME??[
    "C:/Program Files/Google/Chrome/Application/chrome.exe","/usr/bin/google-chrome","/usr/bin/chromium",
  ].find(existsSync)});
  try {await preferences(chrome);await enlargedAdvScaling(chrome);await enlarged(chrome);} finally {await chrome.close();}
  if (!process.argv.includes("--chromium")) {
    const ff=await firefox.launch({firefoxUserPrefs:{"font.minimum-size.zh-CN":26,"font.minimum-size.x-western":26}});
    try {await enlarged(ff);} finally {await ff.close();}
  }
  assert.deepEqual(errors,[]);
} finally {await server?.close();}
