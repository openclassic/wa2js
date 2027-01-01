// After npm run pack, start npm run dev -- --port 4174 and run node tools/test_manual.ts.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright-core";
import { findChromiumExecutable, startSubpathServer } from "./test_dist_pack_e2e.ts";

async function check(page: Page, base: string, packed: boolean) {
  const errors: string[] = [];
  const manual = new URL("manual/", base).href;
  const responses = new Set<string>();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.location().url + " " + msg.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(response.status() + " " + response.url());
    if (response.url().startsWith(manual)) {
      if (response.fromServiceWorker() !== packed)
        errors.push("Unexpected manual delivery " + response.url());
      responses.add(response.url().slice(manual.length));
    }
  });
  await page.goto(base);
  await page.getByRole("button", { name: "手册", exact: true }).click();
  const select = page.getByRole("combobox", { name: "手册目录" });
  const ids = await select
    .locator("option")
    .evaluateAll((items) => items.map((item) => (item as HTMLOptionElement).value));
  assert.equal(new Set(ids).size, 13);
  const frame = page.locator(".manual-panel iframe");
  const texts = new Set<string>();
  for (const id of ids) {
    await select.selectOption(id);
    const url = manual + id + ".htm";
    await page.waitForFunction((url) => {
      const doc = document.querySelector<HTMLIFrameElement>(".manual-panel iframe")?.contentDocument;
      return doc?.URL === url && doc.documentElement?.lang === "zh-CN";
    }, url);
    const result = await frame.evaluate(async (el: HTMLIFrameElement) => {
      const doc = el.contentDocument!;
      const win = el.contentWindow!;
      for (const img of doc.images) await img.decode();
      return {
        html: doc.body.innerHTML.length,
        text: doc.body.innerText,
        encoding: doc.characterSet,
        widths: Array.from(doc.images, (img) => img.naturalWidth),
        overflow: doc.scrollingElement!.scrollWidth - win.innerWidth,
      };
    });
    assert(result.html > 500 && result.text.length > (id.startsWith("scenario") ? 500 : 100), id);
    assert(!result.text.includes("\uFFFD") && /[一-龥]/.test(result.text), id);
    assert.equal(result.encoding, "UTF-8");
    assert.equal(result.widths.length, id === "scenario4" ? 2 : ["first", "setup"].includes(id) ? 1 : 0, id);
    assert(
      result.widths.every((w) => w > 0),
      id,
    );
    assert(result.overflow <= 1, id + " overflow " + result.overflow);
    texts.add(result.text);
    if (process.env.SHOTS && ["spec", "scenario4", "scenario1", "thanks"].includes(id))
      await page
        .locator(".manual-panel")
        .screenshot({ path: resolve(process.env.SHOTS, (packed ? "pack" : "dev") + "-" + id + ".png") });
    const scroll = await frame.evaluate((el: HTMLIFrameElement) => {
      const doc = el.contentDocument!;
      el.contentWindow!.scrollTo(0, doc.scrollingElement!.scrollHeight);
      return el.contentWindow!.scrollY;
    });
    if (id.startsWith("scenario")) assert(scroll > 0, id);
    assert(responses.has(id + ".htm"), url);
    console.log(id, result.html, result.text.length, result.widths, scroll);
  }
  assert.equal(texts.size, 13);
  await page.frameLocator(".manual-panel iframe").locator("body").press("Escape");
  await frame.waitFor({ state: "detached" });
  // The original frameset is also shipped. Check its case-sensitive logo and named frame links.
  await page.goto(manual + "index.htm");
  const menu = page.frame({ name: "menu" })!;
  assert(await menu.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth > 0));
  for (const id of [...ids.slice(1), ids[0]]) {
    await menu
      .locator('a[href="' + id + '.htm"]')
      .first()
      .click();
    await page.frame({ name: "main" })!.waitForURL(manual + id + ".htm");
  }
  assert.deepEqual(errors, []);
  console.log("Manual passed", base);
}

const server = await startSubpathServer(resolve("dist-pack/balanced"));
const browser = await chromium.launch({ executablePath: findChromiumExecutable() });
try {
  for (const base of [process.env.BASE ?? "http://localhost:4174/", server.baseUrl]) {
    const page = await browser.newPage({ viewport: { width: 1240, height: 850 }, reducedMotion: "reduce" });
    await check(page, base, base === server.baseUrl);
    await page.close();
  }
  assert.deepEqual(server.escapedRootRequests, []);
} finally {
  await browser.close();
  await server.close();
}
