import { chromium } from "playwright-core";
import { preview } from "vite-plus";
import assert from "node:assert/strict";
import { scriptGain } from "../../src/engine/core/sound.ts";
import { readFileSync } from "node:fs";
import { newRoute } from "../../src/engine/core/flow.ts";
import { choiceLabel } from "../../src/engine/core/runner.ts";
import { cursorAt } from "../../src/engine/core/save.ts";

// Bind Play to the LSCR command that issued it. DirectSound reuses
// buffer addresses, including for unrelated channels.
function compareWine(cues, fade, path) {
  const commands = ["f90", "101c", "1254", "1528", "1820", "18fc", "1c04", "1fe4"];
  const db = new Map(),
    native = [],
    envelope = [];
  let pc,
    se,
    stopping = false;
  for (const row of readFileSync(path, "utf8").split("\n")) {
    const [time, , kind, id, value] = row.split(" ");
    const t = Number(time) / 1e6;
    if (kind === "cmd") {
      pc = id;
      if (pc === "1f0c" && native.length === 7) stopping = true;
    }
    if (kind === "vol") {
      db.set(id, Number(value));
      if (stopping && id === se && Number(value) !== envelope.at(-1)?.db) {
        envelope.push({ db: Number(value), t });
        if (Number(value) === -10000) break;
      }
    }
    if (kind === "play" && pc === commands[native.length]) {
      if (!native.length) se = id;
      native.push({ t, db: db.get(id) });
    }
  }
  assert.equal(native.length, cues.length, "Incomplete Wine CC trace");
  assert.equal(envelope.at(-1)?.db, -10000);
  const dbOf = (g) => (g === 0 ? -10000 : Math.round(2000 * Math.log10(g)));
  const rows = cues.map((c, i) => ({
    cue: c.name,
    wine: native[i].t - native[0].t,
    chromium: c.audio - cues[0].audio,
    wineDb: native[i].db,
    chromiumDb: dbOf(c.level),
  }));
  for (const f of [envelope[0], envelope.at(-1)]) {
    const sample = fade.find((s) => dbOf(s.level) === f.db);
    assert.ok(sample, "Missing SE fade level " + f.db);
    rows.push({
      cue: "SE 9602 fade",
      wine: f.t - native[0].t,
      chromium: sample.audio - cues[0].audio,
      wineDb: f.db,
      chromiumDb: dbOf(sample.level),
    });
  }
  console.table(rows);
  for (const [i, r] of rows.entries()) {
    assert.equal(r.chromiumDb, r.wineDb);
    assert.ok(Math.abs(r.wine - r.chromium) < 2.5, r.cue + " drift");
    if (i && i < cues.length) {
      const prev = rows[i - 1];
      assert.ok(Math.abs(r.wine - prev.wine - (r.chromium - prev.chromium)) < 1.25, r.cue + " interval");
    }
  }
  assert.ok(Math.abs(envelope.at(-1).t - envelope[0].t - (fade.at(-1).audio - fade[0].audio)) < 0.3);
}

async function opening(page) {
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await click("章节选择");
  await click("CC 篇");
  await page.waitForFunction(() => window.__wa2?.scene === "2001");
  const events = await page.evaluate(async () => {
    const found = [],
      start = performance.now();
    let last;
    while (performance.now() - start < 195000) {
      const { idx, audioState } = window.__wa2;
      const { active, seconds, fading } = audioState;
      for (const c of active) {
        const name = c.url.split("/").pop().split(".")[0];
        if (c.scheduled && seconds > c.started && c.level > 0 && !found.some((e) => e.name === name))
          found.push({ name, idx, level: c.level, t: (performance.now() - start) / 1000, audio: c.started });
      }
      const fade = fading.find((c) => c.url.endsWith("/se00963.ogg"));
      if (fade && fade.level !== last) {
        last = fade.level;
        found.push({ name: "fade", idx, level: last, t: (performance.now() - start) / 1000, audio: seconds });
      }
      if (found.some((e) => e.name === "se00961") && !fade) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    return found;
  });
  const fade = events.filter((e) => e.name === "fade");
  const expected = ["se00963", "v00405", "v00082", "v00083", "v00406", "v00091", "v00092", "se00961"];
  const cues = events.filter((e) => expected.includes(e.name));
  console.table([...cues, fade[0], fade.at(-1)].filter(Boolean).sort((a, b) => a.t - b.t));
  assert.deepEqual(
    cues.map((e) => e.name),
    expected,
  );
  for (const [i, e] of cues.entries())
    assert.ok(Math.abs(e.level - scriptGain([23, 147, 148, 148, 147, 148, 148, 147][i])) < 1e-6);
  for (const [a, b] of [
    [1, 2],
    [4, 5],
  ])
    for (const k of ["t", "audio"]) {
      const gap = cues[b][k] - cues[a][k];
      assert.ok(gap >= 32.9 && gap < 34.5, String(gap));
    }
  assert.ok(fade.length >= 20);
  assert.ok(fade.every((f, i) => !i || f.level < fade[i - 1].level));
  assert.ok(fade.at(-1).level <= scriptGain(1) + 1e-6);
  assert.ok(Math.abs(fade.at(-1).audio - fade[0].audio - 2.2) < 0.25);
  const path = process.env.WA2_TRACE;
  if (path) compareWine(cues, fade, path);
}

async function locale(page, base) {
  const key = (k) => page.keyboard.press(k);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const checkLayout = async () =>
    assert.deepEqual(
      await page.evaluate(() => {
        const nodes = [
          document.documentElement,
          ...document.querySelectorAll(
            ".dialogue-body,.dialogue-speaker,.story-choices button,.history-line p,.options select",
          ),
        ];
        return nodes
          .filter(
            (n) =>
              n.clientWidth && (n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1),
          )
          .map((n) => n.className || n.tagName);
      }),
      [],
    );
  const script = (scene) => JSON.parse(readFileSync("asset-pack/data/scenario/" + scene + ".json")).ops;
  const tokens = (scene, lang) =>
    readFileSync(
      "asset-pack/data/" + (lang === "ja" ? "locales/ja" : "scripts/root") + "/" + scene + ".txt",
      "utf8",
    ).split(",");
  const speakerAt = (ops, idx) => ops.slice(0, idx).findLast((o) => o.t === "speaker")?.token ?? 0;
  function expectedLine(scene, idx, lang) {
    const ops = script(scene),
      bank = tokens(scene, lang);
    return [bank[speakerAt(ops, idx)], bank[ops[idx].token]];
  }
  async function seed(scene, idx) {
    const ops = script(scene);
    if (idx === undefined) idx = ops.findIndex((o) => o.t === "choice");
    const speaker = speakerAt(ops, idx);
    const save = {
      scene,
      idx,
      speaker,
      scope: "root",
      label: "",
      at: "",
      sprites: {},
      bg: null,
      filter: null,
      route: newRoute(),
      cursor: cursorAt(ops[idx]),
    };
    await page.evaluate((s) => localStorage.setItem("wa2.save.auto", JSON.stringify(s)), save);
    await page.goto(base + "?resume=" + scene + "-" + idx);
    await page.getByRole("button", { name: /自动档/ }).click();
    await page.waitForFunction((i) => window.__wa2?.idx === i, idx);
  }
  const select = page.locator(".options select").filter({ has: page.locator('option[value="ja"]') });
  async function change(lang) {
    await key("Escape");
    await button("设定").click();
    await select.selectOption({ label: lang === "ja" ? "日本語" : "简体中文" });
    await checkLayout();
    await key("Escape");
    if (await page.locator(".reading-menu").isVisible()) await key("Escape");
    await select.waitFor({ state: "hidden" });
  }
  async function line(speaker, text) {
    await page.locator(".dialogue-body").getByText(text, { exact: false }).first().waitFor();
    assert.equal((await page.locator(".dialogue-speaker").innerText()).trim(), speaker);
    await checkLayout();
    await key("b");
    await page
      .locator(".history-line p")
      .filter({ hasText: speaker + "：" + text })
      .first()
      .waitFor();
    await checkLayout();
    await key("Escape");
  }
  const zh = expectedLine("2003", 73, "zh"),
    ja = expectedLine("2003", 73, "ja");
  assert.ok(zh.every((s, i) => s && s !== ja[i]));
  await seed("2003", 73);
  await line(...zh);
  await key("q");
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("wa2.save.quick"))?.idx === 73);
  await change("ja");
  await line(...ja);
  await seed("2002", 400);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("wa2.settings")).locale), "ja");
  await line(...expectedLine("2002", 400, "ja"));
  await key("l");
  await page.waitForFunction(() => window.__wa2?.scene === "2003" && window.__wa2.idx === 73);
  await line(...ja);
  await change("zh");
  await line(...zh);
  await change("ja");
  await seed("2003");
  const rows = page.locator(".story-choices button");
  await rows.first().waitFor();
  const labels = () => rows.locator("span").allTextContents();
  const options = script("2003").find((op) => op.t === "choice").options;
  const expected = (lang) => options.map((o) => choiceLabel(tokens("2003", lang)[o.token]).text);
  const japanese = await labels();
  assert.deepEqual(japanese, expected("ja"));
  await checkLayout();
  await change("zh");
  const chinese = await labels();
  assert.deepEqual(chinese, expected("zh"));
  assert.ok(japanese.length === 2 && chinese.length === 2 && chinese.every((s, i) => s && s !== japanese[i]));
  await checkLayout();
  await change("ja");
  assert.deepEqual(await labels(), japanese);
  await checkLayout();
  console.log("Live dialogue, speaker, history, restore, next scene and choices passed");
}

const server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: process.argv.includes("--locale") ? ["--disable-audio-output"] : [],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const base = server.resolvedUrls.local[0];
  await page.goto(base);
  if (process.argv.includes("--locale")) {
    page.setDefaultTimeout(12000);
    page.setDefaultNavigationTimeout(45000);
    try {
      await locale(page, base);
    } catch (error) {
      console.log(error, errors);
      console.log((await page.locator("body").innerText()).slice(0, 400));
      throw error;
    }
  } else await opening(page);
  assert.deepEqual(errors, []);
  console.log("No console or page errors");
} finally {
  await browser?.close();
  await server.close();
}
