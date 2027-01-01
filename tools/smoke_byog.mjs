import { chromium } from "playwright-core";
import { preview } from "vite-plus";
import assert from "node:assert/strict";
import { request } from "node:http";
const server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
const base = server.resolvedUrls.local[0];
let browser;
try {
  for (const path of [
    "/oracle/test.json",
    "/work/source/x",
    "/asset-pack/data/manifest.json",
    "/data/%2e%2e/oracle/a",
    "/dist-pack/x",
    "/@fs/work/a",
  ]) {
    const status = await new Promise((resolve, reject) =>
      request(base, { path }, (r) => {
        r.resume();
        resolve(r.statusCode);
      })
        .on("error", reject)
        .end(),
    );
    assert.equal(status, 404, path);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  for (const scene of ["1001", "2001"]) {
    const page = await browser.newPage({ reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(r.url());
    });
    page.setDefaultTimeout(30000);
    await page.goto(base);
    const button = (name) => page.getByRole("button", { name, exact: true });
    await button("开始游戏").waitFor();
    if (scene === "1001") {
      await button("开始游戏").click();
      await page.locator("video").waitFor();
      await page.mouse.click(620, 350);
    } else {
      await button("章节选择").click();
      await button("CC 篇").click();
    }
    await page.waitForFunction((id) => window.__wa2?.scene === id && window.__wa2.line, scene);
    const banks = await page.evaluate(async (id) => {
      const m = await (await fetch("data/manifest.json")).json();
      const sizes = {};
      for (const [lang, dir] of Object.entries(m.locales)) {
        const key = dir + "/" + id + ".txt";
        const resp = await fetch("data/" + key, { integrity: m.integrity[key] });
        if (!resp.ok) throw new Error(key);
        sizes[lang] = (await resp.text()).split(",").length;
      }
      return sizes;
    }, scene);
    assert.equal(new Set(Object.values(banks)).size, 1);
    console.log("Verified token counts", banks);
    await page.waitForTimeout(500);
    assert.deepEqual(errors, []);
    console.log("Title and first line", scene, "passed");
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
