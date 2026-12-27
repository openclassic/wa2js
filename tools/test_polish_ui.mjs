import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
import { previewFast } from "./preview_fast.mjs";

const server = process.env.BASE ? null : await previewFast(0);
const base = process.env.BASE ?? server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ??
    [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "/usr/bin/chromium",
      "/usr/bin/google-chrome",
    ].find(existsSync),
});

function matrixRotationSign(transform) {
  const m = /^matrix\(([^,]+),\s*([^,]+),/.exec(transform);
  assert(m, `expected 2D matrix transform, got ${transform}`);
  return Math.sign(Number(m[2]));
}

try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  const requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));

  // Track scheduled vs stopped Web Audio sources to verify live Title BGM survival across GameView -> Title.
  await page.addInitScript(() => {
    window.__bgmSources = [];
    const origStart = AudioBufferSourceNode.prototype.start;
    const origStop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (...args) {
      const rec = { duration: this.buffer?.duration ?? 0, loop: this.loop, stopped: false };
      this.__rec = rec;
      window.__bgmSources.push(rec);
      return origStart.apply(this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      if (this.__rec) this.__rec.stopped = true;
      return origStop.apply(this, args);
    };
  });

  // Task 2 & Task 3: Title screen has no .title-credit / T0020.png and plays Title BGM (track 31).
  await page.goto(base);
  await page.locator(".title-logo").waitFor();
  assert.equal(await page.locator(".title-credit").count(), 0, ".title-credit must not exist");
  assert(!requests.some((p) => p.includes("T0020.png")), "T0020.png must not be requested");
  await page.waitForFunction(() =>
    performance.getEntriesByType("resource").some((e) => e.name.endsWith("/bgm00052.ogg")),
  );
  assert(
    requests.some((p) => p.endsWith("/bgm00052.ogg")),
    "Title screen must request official Title BGM bgm00052.ogg",
  );

  // Task 1: Unseen vs already-read bookmark visibility and .dialogue-cue separation.
  await page.goto(base + "#scene=2003");
  await page.waitForSelector(".dialogue.revealed");

  const unseen = await page.evaluate(() => {
    const dlg = document.querySelector(".dialogue");
    const cue = document.querySelector(".dialogue-cue");
    const dRect = dlg.getBoundingClientRect();
    const cRect = cue.getBoundingClientRect();
    const cStyle = getComputedStyle(cue);
    return {
      readCount: document.querySelectorAll(".dialogue-read").length,
      cueBg: cStyle.backgroundImage,
      cueOpacity: Number(cStyle.opacity),
      cueTransform: cStyle.transform,
      cueOnRight: cRect.left > dRect.left + dRect.width * 0.7,
    };
  });
  assert.equal(unseen.readCount, 0, "unseen line must not render .dialogue-read");
  assert.equal(unseen.cueBg, "none", ".dialogue-cue must not use sys_00011 atlas");
  assert.equal(unseen.cueOpacity, 1, ".dialogue-cue must be visible on revealed line");
  assert.equal(unseen.cueOnRight, true, ".dialogue-cue must remain on right side");
  assert.equal(matrixRotationSign(unseen.cueTransform), -1, "completed cue must point right (-45deg)");

  await page.keyboard.press("Space");
  await page.waitForSelector(".dialogue.revealed");
  assert.equal(await page.locator(".dialogue-read").count(), 0, "second unseen line must not render .dialogue-read");

  // Rewind to line 1 (now already read).
  await page.keyboard.press("PageUp");
  await page.waitForSelector(".dialogue.revealed .dialogue-read");
  const seen = await page.evaluate(() => {
    const dlg = document.querySelector(".dialogue");
    const mark = document.querySelector(".dialogue-read");
    const cue = document.querySelector(".dialogue-cue");
    const dRect = dlg.getBoundingClientRect();
    const mRect = mark.getBoundingClientRect();
    const cRect = cue.getBoundingClientRect();
    const mStyle = getComputedStyle(mark);
    const cStyle = getComputedStyle(cue);
    return {
      ariaHidden: mark.getAttribute("aria-hidden"),
      pointerEvents: mStyle.pointerEvents,
      display: mStyle.display,
      bg: mStyle.backgroundImage,
      leftOffset: mRect.left - dRect.left,
      bottomOffset: dRect.bottom - mRect.bottom,
      width: mRect.width,
      height: mRect.height,
      cueBg: cStyle.backgroundImage,
      cueTransform: cStyle.transform,
      cueOnRight: cRect.left > dRect.left + dRect.width * 0.7,
      overlaps:
        mRect.left < cRect.right &&
        mRect.right > cRect.left &&
        mRect.top < cRect.bottom &&
        mRect.bottom > cRect.top,
    };
  });
  assert.equal(seen.ariaHidden, "true");
  assert.equal(seen.pointerEvents, "none");
  assert.equal(seen.display, "block");
  assert(seen.bg.includes("sys_00011.png"), "bookmark must use sys_00011.png");
  assert(Math.abs(seen.leftOffset - 56) < 0.5, `left offset ${seen.leftOffset} != 56`);
  assert(Math.abs(seen.bottomOffset - -12) < 0.5, `bottom offset ${seen.bottomOffset} != -12`);
  assert(Math.abs(seen.width - 40) < 0.5, `width ${seen.width} != 40`);
  assert(Math.abs(seen.height - 40) < 0.5, `height ${seen.height} != 40`);
  assert.equal(seen.cueBg, "none");
  assert.equal(seen.cueOnRight, true);
  assert.equal(seen.overlaps, false);
  assert.equal(matrixRotationSign(seen.cueTransform), -1, "completed read cue must point right (-45deg)");

  // Overflow (has-more) keeps .dialogue-cue on right as down-chevron (+45deg) and .dialogue-read at bottom-left.
  const overflow = await page.evaluate(() => {
    const dlg = document.querySelector(".dialogue");
    const host = document.querySelector(".dialogue-body > div");
    const prev = host.textContent;
    host.textContent = "春".repeat(300);
    dlg.classList.add("has-more");
    const dRect = dlg.getBoundingClientRect();
    const mRect = document.querySelector(".dialogue-read").getBoundingClientRect();
    const cRect = document.querySelector(".dialogue-cue").getBoundingClientRect();
    const cTransform = getComputedStyle(document.querySelector(".dialogue-cue")).transform;
    const out = {
      cueOnRight: cRect.left > dRect.left + dRect.width * 0.7,
      bookmarkOnLeft: mRect.left - dRect.left < 60,
      overlaps:
        mRect.left < cRect.right &&
        mRect.right > cRect.left &&
        mRect.top < cRect.bottom &&
        mRect.bottom > cRect.top,
      cTransform,
    };
    host.textContent = prev;
    dlg.classList.remove("has-more");
    return out;
  });
  assert.equal(overflow.cueOnRight, true, "overflow cue must stay on right");
  assert.equal(overflow.bookmarkOnLeft, true, "bookmark must stay at bottom-left on overflow");
  assert.equal(overflow.overlaps, false, "bookmark and overflow cue must not overlap");
  assert.equal(matrixRotationSign(overflow.cTransform), 1, "overflow cue must point down (+45deg)");

  // AUTO mode (.mode-badge) hides the bottom-left bookmark.
  await page.keyboard.press("a");
  await page.waitForSelector(".mode-badge");
  assert.equal(
    await page.locator(".dialogue-read").evaluate((el) => getComputedStyle(el).display),
    "none",
    "bookmark must hide when AUTO .mode-badge is active",
  );
  await page.keyboard.press("a");
  await page.locator(".mode-badge").waitFor({ state: "detached" });

  // Non-desktop layout hides the bottom-left bookmark.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(
    await page.locator(".dialogue-read").evaluate((el) => getComputedStyle(el).display),
    "none",
    "bookmark must hide in portrait layout",
  );

  // Novel page does not render .dialogue-read even for already-read paragraphs.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(base + "#scene=5000");
  await page.waitForSelector(".novel-page .dialogue.revealed");
  await page.keyboard.press("Space");
  await page.waitForSelector(".novel-page .dialogue.revealed");
  await page.keyboard.press("PageUp");
  await page.waitForSelector(".novel-page .dialogue.revealed");
  assert.equal(await page.locator(".dialogue-read").count(), 0, "novel page must not render .dialogue-read");

  // Task 3 real-browser handoffs: Title -> StartupMovie -> Title -> Gallery -> Title -> GameView -> Title.
  await page.goto(base);
  await page.locator(".title-logo").waitFor();
  await page.mouse.click(20, 20);
  await page.waitForFunction(() =>
    window.__bgmSources.some((s) => Math.abs(s.duration - 38.38) < 0.2 && !s.stopped),
  );

  // StartupMovie immediately stops Title BGM; returning restarts it.
  await page.getByRole("button", { name: "播放启动影片", exact: true }).click();
  await page.locator(".startup").waitFor();
  await page.waitForFunction(() => window.__bgmSources.every((s) => s.stopped));
  await page.getByRole("button", { name: "返回标题", exact: true }).click();
  await page.locator(".startup").waitFor({ state: "detached" });
  await page.waitForFunction(() =>
    window.__bgmSources.some((s) => Math.abs(s.duration - 38.38) < 0.2 && !s.stopped),
  );

  // Gallery Music Room takes over cleanly; closing resumes Title BGM.
  await page.getByRole("button", { name: "回想", exact: true }).click();
  await page.getByRole("button", { name: "音乐", exact: true }).click();
  await page.locator(".album-music button").first().click();
  await page.getByText("播放中", { exact: true }).waitFor();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await page.locator(".album").waitFor({ state: "detached" });
  await page.waitForFunction(() =>
    window.__bgmSources.some((s) => Math.abs(s.duration - 38.38) < 0.2 && !s.stopped),
  );

  // Enter GameView (2003), then return to Title via Menu -> 回到标题: Title BGM must survive unmount!
  await page.goto(base + "#scene=2003");
  await page.waitForSelector(".dialogue.revealed");
  await page.evaluate(() => {
    window.__bgmSources.length = 0;
  });
  await page.getByRole("button", { name: "菜单", exact: true }).click();
  await page.getByRole("button", { name: "回到标题", exact: true }).click();
  await page.locator(".title-logo").waitFor();
  await page.waitForFunction(() =>
    window.__bgmSources.some((s) => Math.abs(s.duration - 38.38) < 0.2 && !s.stopped),
  );
  // Wait a couple of frames to verify no delayed unmount callback cancels the active Title BGM.
  await page.waitForTimeout(250);
  const activeTitleBgm = await page.evaluate(() =>
    window.__bgmSources.filter((s) => Math.abs(s.duration - 38.38) < 0.2 && !s.stopped).length,
  );
  assert(activeTitleBgm >= 1, "Title BGM must remain active after returning from GameView");

  assert.deepEqual(errors, []);
  console.log("Polish UI tests passed: read bookmark, no .title-credit, Title BGM & GameView->Title handoff");
} finally {
  await browser.close();
  await server?.close();
}
