import assert from "node:assert/strict";
import fs from "node:fs";
import { resolve } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "./build_oracle.mjs";

const root = ["work/source", "work/source/WhiteAlbum2"].find((p) => fs.existsSync(p + "/WA2.exe"));
if (!root) {
  console.log("SKIP render oracle: supply the private installation under work/source");
  process.exit(0);
}
const dir = resolve("work/oracle"),
  game = dir + "/game",
  out = dir + "/render";
fs.mkdirSync(out, { recursive: true });
const { audit } = await import("./visual_audit.mjs");
audit(root + "/WA2.exe", out);
const local = resolve("work/spike");
const env = {
  ...process.env,
  PATH: local + "/usr/bin:" + process.env.PATH,
  LD_LIBRARY_PATH: [local + "/usr/lib64", process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
  WINEARCH: "win32",
  WINEPREFIX: resolve("work/wineprefix"),
  WINEDEBUG: "-all",
  LANG: "ja_JP.UTF-8",
  LC_ALL: "ja_JP.UTF-8",
  LIBGL_ALWAYS_SOFTWARE: "1",
  WINEDLLOVERRIDES: "mscoree,mshtml,winedbg=;d3d9=n,b",
  WA2_FRAME: "380",
  WA2_RENDER: "1",
  XAUTHORITY: out + "/auth",
  DISPLAY: ":" + (200 + (process.pid % 1000)),
};
if (fs.existsSync(local + "/alsa.conf")) env.ALSA_CONFIG_PATH = local + "/alsa.conf";
delete env.WA2_CC;
delete env.WA2_FIXTURES;
const run = (bin, ...args) => execFileSync(bin, args, { env, encoding: "utf8", timeout: 5000 });
const samples = [];
function record(scene, pc, target, tick, frame) {
  const key = scene + "-" + pc + "-" + target;
  const bytes = fs.readFileSync(dir + "/frames/frame-" + frame + ".rgba");
  assert.equal(bytes.length, 1280 * 720 * 4);
  fs.writeFileSync(out + "/" + key + ".rgba", bytes);
  samples.push({ key, scene, pc, tick, frame });
}
async function capture(scene, exe) {
  const trace = game + "/trace.log";
  if (fs.existsSync(trace)) fs.renameSync(trace, out + "/previous-" + Date.now() + ".log");
  const fd = fs.openSync(out + "/" + scene + ".log", "w");
  const wine = spawn("wine32", [exe], {
    cwd: game,
    env: scene === "2001" ? { ...env, WA2_CC: "1" } : scene === "3000" ? { ...env, WA2_FIXTURES: "1" } : env,
    stdio: ["ignore", fd, fd],
  });
  fs.closeSync(fd);
  let started = false;
  try {
    for (let i = 0; i < 750; i++) {
      await sleep(250);
      assert.equal(wine.exitCode, null, "Wine exited early");
      if (!fs.existsSync(trace)) continue;
      const log = fs.readFileSync(trace, "latin1");
      // A missing DirectShow codec can open an OK dialog for each movie.
      let windows;
      try {
        windows = run("xdotool", "search", "--onlyvisible", "--name", ".", "getwindowgeometry", "%@");
      } catch {
        continue;
      }
      if (/Geometry: (178|189)x72/.test(windows)) {
        run("xdotool", "mousemove", "800", "526", "click", "1");
        continue;
      }
      if (!started && log.includes(" capture 380 0\n")) {
        if (scene === "1001") record("title", "menu", 0, 0, 380);
        assert(windows.includes("Position: 160,152") && windows.includes("Geometry: 1280x740"), windows);
        run(
          "xdotool",
          "mousemove",
          "800",
          "545",
          "sleep",
          "0.4",
          "click",
          "1",
          "sleep",
          "1",
          "click",
          "1",
          "mousemove",
          "5",
          "5",
        );
        started = true;
      }
      const rows = [...log.matchAll(/ sample (\d+) (\w+) (\d+) (\d+) (\d+)\n/g)];
      if (
        scene === "3000" ? rows.length < 29 : !rows.some((r) => r[2] === (scene === "1001" ? "3a4" : "c94"))
      )
        continue;
      if (!log.includes(" capture " + rows.at(-1)[5] + " 0\n")) continue;
      for (const [, id, pc, target, tick, frame] of rows) {
        assert.equal(id, scene);
        assert(log.includes(" capture " + frame + " 0\n"));
        record(id, pc, +target, +tick, +frame);
      }
      fs.writeFileSync(out + "/" + scene + ".trace.log", log, "latin1");
      return;
    }
    throw Error("Wine timeout " + scene);
  } finally {
    wine.kill();
    await sleep(1000);
  }
}
async function live() {
  const docs = resolve(env.WINEPREFIX, "drive_c", "users", process.env.USER, "Documents");
  assert(fs.realpathSync(docs).startsWith(env.WINEPREFIX + "/"), "Use isolated Wine Documents");
  const pins = {
    "WA2.exe": "c395d93f74695d2bb7a4fb2fe30486a5d37715b4c30bf20451883569bba3990b",
    "WA2_chs.exe": "2f39343e7db7fc7e872687b1cef86d213d2e6902b22b36ef5517b7f6a115415f",
  };
  const chs = fs.existsSync(root + "/WA2_chs.exe");
  for (const [name, pin] of Object.entries(pins)) {
    if (!chs && name === "WA2_chs.exe") continue;
    assert.equal(
      createHash("sha256")
        .update(fs.readFileSync(root + "/" + name))
        .digest("hex"),
      pin,
    );
  }
  build(true);
  fs.cpSync(root, game, { recursive: true, force: false });
  for (const name of Object.keys(pins))
    if (fs.existsSync(root + "/" + name)) fs.copyFileSync(root + "/" + name, game + "/" + name);
  fs.copyFileSync(dir + "/d3d9.dll", game + "/d3d9.dll");
  fs.writeFileSync(env.XAUTHORITY, "", { mode: 0o600 });
  run("xauth", "add", env.DISPLAY, ".", randomBytes(16).toString("hex"));
  const display = spawn(
    "Xvfb",
    [env.DISPLAY, "-screen", "0", "1600x1000x24", "-nolisten", "tcp", "-auth", env.XAUTHORITY],
    { env },
  );
  display.stderr.pipe(process.stderr);
  try {
    await sleep(1000);
    assert.equal(display.exitCode, null);
    await capture("3000", "WA2.exe");
    await capture("1001", "WA2.exe");
    await capture("2001", chs ? "WA2_chs.exe" : "WA2.exe");
    assert.equal(samples.length, 39);
    fs.writeFileSync(out + "/samples.json", JSON.stringify(samples));
  } finally {
    display.kill();
  }
}
if (process.argv.includes("--reuse")) samples.push(...JSON.parse(fs.readFileSync(out + "/samples.json")));
else await live();

assert.equal(samples.length, 39, "Incomplete render batch");
assert.equal(new Set(samples.map((s) => s.key)).size, 39);
const trace = fs.readFileSync(out + "/3000.trace.log", "latin1");
const pen = fs.readFileSync(out + "/1001.trace.log", "latin1").match(/ pen \d+ (\d+) (\d+) (\d+)/);
assert.equal(pen?.[1], "1", "First ADV string should reach the terminator");
console.log("ADV complete, native pen", pen[2], pen[3]);
const { interludePlan } = await import("../../src/engine/core/interludeScript.ts");
const { lscr } = await import("../byog/native.ts");
const { numbers } = await import("../byog/effects.ts");
const catchScript = lscr(fs.readFileSync("asset-pack/oracle/root/script/catch.bnr"));
function cueArgs(call) {
  // cmd records the byte address of the function id, after tag 4.
  const idPc = trace.slice(0, call.index).trimEnd().split("\n").at(-2).split(" ").at(-2);
  const pc = parseInt(idPc, 16);
  const stmt = catchScript.statements.find((s) => s.offset + 4 * (s.words.length - 1) === pc);
  assert.equal(stmt?.words.at(-1), +call[3]);
  return numbers(stmt.words.slice(0, -2));
}
const labels = [0, 1, 100, 101, 102];
const cues = [...trace.matchAll(/ cue (\d+) (\d+) (\d+)\n/g)];
assert.equal(cues.length, 12);
for (const [i, label] of labels.entries()) {
  const plan = interludePlan(label);
  const calls = cues.filter((c) => +c[1] === i + 1);
  assert.deepEqual(
    calls.map((c) => +c[3]),
    label < 100 ? [165, 195, 166] : [165, 166],
  );
  assert.equal(+calls[0][2], plan.soundAt);
  assert.deepEqual(cueArgs(calls[0]), [3, plan.sound, 0, 0, 255, 0]);
  assert.deepEqual(cueArgs(calls.at(-1)), [3, 60]);
  const segment = trace.slice(calls[0].index).split(" vm ", 1)[0];
  assert.match(segment, / play \w+ 0\n/, "DirectSound did not start during SEP dispatch");
  const end = +calls.at(-1)[2];
  if (plan.kind === "logo") {
    assert.equal(+calls[1][2], plan.timerAt);
    const fade = trace.slice(calls[1].index, calls.at(-1).index).split(" cmd 1b8c 153");
    assert.equal(fade.length, 2);
    assert.equal(end - plan.timerAt - (fade[0].match(/ vm CATCH /g) ?? []).length, plan.stopAt - plan.fadeAt);
  } else assert.equal(end, plan.stopAt);
  console.log("CATCH", label, "SE", plan.sound, "play tick", plan.soundAt, "fade tick", end);
}
assert(!/ cmd \w+ (158|160|232)\n/.test(trace), "unexpected BGM start");
for (const sample of samples.filter((s) => s.pc.startsWith("catch"))) {
  const label = +sample.pc.slice(5);
  const index = labels.indexOf(label) + 1;
  assert(index);
  const timer = trace.match(
    new RegExp(
      " sample 3000 " + sample.pc + " \\d+ " + sample.tick + " " + sample.frame + "\\n\\d+ \\d+ timer (\\d+)",
    ),
  );
  assert(timer);
  sample.timer = +timer[1];
  if (interludePlan(label).weather) {
    const weather = trace.match(new RegExp(" weather " + index + " (\\d+)"));
    assert(weather);
    sample.seed = +weather[1];
  }
}
console.table(samples);
const { chromium } = await import("playwright-core");
const { preview } = await import("vite-plus");
const { build: bundle } = await import("esbuild");
const js = await bundle({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
export {configureMedia,mediaUrl} from "./src/platforms/web/assets/media.ts"
export {InterludeLayer} from "./src/platforms/web/renderer/interlude.ts"
export {Stage} from "./src/platforms/web/renderer/canvasStage.ts"
export {Runner} from "./src/engine/core/runner.ts"
export {newRoute} from "./src/engine/core/flow.ts"
export {CalendarPlan} from "./src/engine/render/cards.ts"
export {handle} from "./src/platforms/web/renderer/textures.ts"
export {paintItems} from "./src/platforms/web/renderer/drawOverlays.ts"
`,
  },
  bundle: true,
  format: "iife",
  globalName: "RenderOracle",
  write: false,
});
const browser = await chromium.launch({ executablePath: process.env.CHROME });
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const rows = [],
  errors = [];
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    serviceWorkers: "block",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => document.querySelector(".title-bg")?.naturalWidth);
  await page.waitForTimeout(2200);
  await page.addScriptTag({ content: js.outputFiles[0].text });
  for (const sample of samples) {
    const { key, scene } = sample;
    let png;
    if (scene === "title") png = await page.screenshot();
    else if (sample.pc === "3a4") {
      const { newRoute } = await import("../../src/engine/core/flow.ts");
      const save = {
        scene,
        scope: "ic",
        route: newRoute(),
        idx: 12,
        speaker: 0,
        at: "",
        label: "",
        sprites: {},
        filter: null,
        bg: "b106010",
      };
      await page.evaluate((blob) => localStorage.setItem("wa2.save.auto", JSON.stringify(blob)), save);
      await page.reload();
      await page.getByRole("button", { name: /自动档/ }).click();
      await page.waitForFunction(
        () =>
          window.__wa2?.idx === 12 && document.querySelector('.revealed .dialogue-cue[data-page="page_02"]'),
      );
      await page.waitForTimeout(700);
      png = await page.screenshot();
      await page.addScriptTag({ content: js.outputFiles[0].text });
    } else
      png = Buffer.from(
        await page.evaluate(async ({ scene, pc, tick, timer, seed }) => {
          const { InterludeLayer, Stage, Runner, newRoute, CalendarPlan, handle, paintItems } =
            window.RenderOracle;
          const json = async (name) => (await fetch("data/" + name + ".json")).json();
          const manifest = await json("manifest"),
            script = await json("scenario/" + (scene === "3000" ? "1001" : scene));
          window.RenderOracle.configureMedia(manifest);
          const canvas = document.createElement("canvas");
          canvas.width = 1280;
          canvas.height = 720;
          const ctx = canvas.getContext("2d", { alpha: false });
          if (pc.startsWith("catch")) {
            const label = Number(pc.slice(5));
            const card = new InterludeLayer(label, manifest, label < 100 ? "ic" : "root", seed);
            for (let i = 0; i < 300; i++) {
              card.draw(ctx);
              if (!card.loading) break;
              await new Promise(requestAnimationFrame);
            }
            if (card.loading) throw Error("Unresolved card");
            card.advance(label < 100 && tick >= 67 ? (67 * 1000) / 60 + timer : (tick * 1000) / 60, tick);
            card.draw(ctx);
            card.dispose();
          } else if (pc === "a98") {
            const card = new CalendarPlan({ ...script.ops[18].rec, scene });
            const sheets = await Promise.all(
              card.urls.map(async (url) => {
                const img = new Image();
                img.src = window.RenderOracle.mediaUrl(url);
                await img.decode();
                return handle(url, img);
              }),
            );
            card.advance((tick * 1000) / 60);
            paintItems(ctx, card.commands(sheets));
          } else {
            const stage = new Stage(),
              vm = new Runner();
            const ic = scene === "1001";
            const probe = scene === "3000";
            const sepia = pc === "23c";
            const flash = pc === "410";
            const cues = probe
              ? [
                  { ev: "tod", v: sepia ? 0 : 2 },
                  { ev: "chroma", v: sepia ? 0 : 255 },
                  {
                    ...script.ops[8].rec,
                    stems: [sepia ? "b106010" : "b106012"],
                    fade: 0,
                    transition: 1,
                    wait: false,
                  },
                  ...(sepia
                    ? []
                    : [
                        {
                          ev: "spr",
                          prefix: "set",
                          show: true,
                          slot: 1,
                          base: 1000,
                          face: 216,
                          file: "set001216.tga",
                          fade: 0,
                        },
                      ]),
                  ...(flash ? [{ ev: "flash", attack: 30, frames: 30, rgb: [255, 255, 255] }] : []),
                ]
              : ic
                ? [script.ops[8].rec]
                : script.visuals[22];
            vm.load(
              scene,
              ",probe",
              { ops: [{ t: "line", token: 1 }], entry: { 0: 0 }, visuals: { 0: cues } },
              newRoute(),
            );
            if (sepia) vm.filter = "sepia";
            vm.step(flash);
            const draw = (t) =>
              stage.draw(ctx, vm, manifest, ic || probe ? "ic" : "root", true, (t * 1000) / 60);
            for (let i = 0; i < 300; i++) {
              draw(0);
              if (!stage.loadingPlate) break;
              await new Promise(requestAnimationFrame);
            }
            if (stage.loadingPlate) throw Error("Unresolved plate");
            for (let t = 1; t <= tick; t++) {
              if (ic) vm.transition.tick = t;
              if (flash) vm.elapsed = (t * 1000) / 60;
              draw(t);
            }
          }
          return canvas.toDataURL().split(",")[1];
        }, sample),
        "base64",
      );
    fs.writeFileSync(out + "/" + key + "-web.png", png);
    const native = fs.readFileSync(out + "/" + key + ".rgba");
    execFileSync("magick", ["-size", "1280x720", "-depth", "8", "rgba:-", out + "/" + key + "-native.png"], {
      input: native,
    });
    const web = execFileSync("magick", ["png:-", "-depth", "8", "rgba:-"], {
      input: png,
      maxBuffer: 4000000,
    });
    assert.equal(web.length, native.length);
    let abs = 0,
      sq = 0,
      changed = 0;
    for (let i = 0; i < native.length; i += 4) {
      let max = 0;
      for (let c = i; c < i + 3; c++) {
        const e = Math.abs(native[c] - web[c]);
        abs += e;
        sq += e * e;
        max = Math.max(max, e);
      }
      if (max > 8) changed++;
    }
    const n = 1280 * 720,
      rmse = Math.sqrt(sq / (3 * n));
    rows.push({
      key,
      MAE: +(abs / (3 * n)).toFixed(3),
      RMSE: +rmse.toFixed(3),
      PSNR: +(20 * Math.log10(255 / rmse)).toFixed(2),
      over8: changed,
    });
  }
  console.table(rows);
  fs.writeFileSync(out + "/metrics.json", JSON.stringify({ width: 1280, height: 720, rows }, null, 2));
  for (const row of rows) {
    const limit = row.key.startsWith("title") ? 30 : row.key.includes("3a4") ? 12 : 3;
    assert(row.MAE < limit, row.key + " exceeds RGB MAE limit " + limit);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
