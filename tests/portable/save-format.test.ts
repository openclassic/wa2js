import { test, expect } from "vite-plus/test";
import { exportSave, isSave } from "../../src/engine/persistence/saveSchema";
import { readFlight, writeFlight } from "../../src/engine/render/weatherFlight";
import { encodeBase64, decodeBase64 } from "../../src/engine/data/base64";
import { utf8Length } from "../../src/engine/data/utf8";
import { setup, save, scenes, at } from "./memory";
const profile = (entries: object) => JSON.stringify({ format: "wa2-web-profile", version: 1, at, entries });

test("v1 preserves the M1 flight bytes and logical audio channels", async () => {
  const { db } = setup();
  const flight = writeFlight(1, 0, 1, 0, 123, 0, []);
  expect(flight).toBe("EQABAAAAAAB7AAAAAAAAAAAAAAA=");
  const weather = { kind: 1, sx: 0, sy: 1, count: 1, enabled: true, live: 0, flight };
  expect(readFlight(weather)?.getUint32(8, true)).toBe(123);
  const sound = {
    bgm: {
      url: "assets/audio/bgm/root/bgm00000.ogg",
      tail: "assets/audio/bgm/root/bgm00001.ogg",
      loop: true,
      vol: 0.5,
      position: { part: 1 as const, seconds: 3.5 },
    },
    voice0: { url: "assets/audio/voice/root/v00727.ogg", loop: false, vol: 1 },
    voice2: { url: "assets/audio/voice/ic/v00406.ogg", loop: false, vol: 0 },
    se6: { url: "assets/audio/se/ic/se08160.ogg", loop: true, vol: 0.75 },
  };
  const point = { ...save, weather, sound };
  expect(JSON.parse(exportSave(point))).toEqual({ format: "wa2-web", version: 1, save: point });
  expect(await db.importSave(exportSave(point), scenes)).toEqual(point);
  expect(isSave({ ...point, weather: { ...weather, flight: flight.slice(1) } })).toBe(false);
  expect(isSave({ ...point, sound: { voice3: sound.voice0 } })).toBe(false);
  expect(db.writeSave(59, point)).toBe(true);
  const raw = await db.backupProfile(scenes);
  const other = setup().db;
  (await other.previewProfile(raw, scenes)).restore();
  expect(other.readSave(59)).toEqual(point);
  expect(other.exportProfileSnapshot()).toBe(raw);
});
test("legacy saves and settings normalize without changing the profile envelope", async () => {
  const { db, durable } = setup();
  const old = { scene: "1001", scope: "ic", idx: 0, label: "old", at, bg: null, filter: null, sprites: {} };
  const settings = {
    style: "modern",
    windowStyle: "classic",
    movieQuality: 1,
    lang: "jp",
    voiceMix: { "3": 0 },
  };
  const raw = profile({
    "wa2.save.auto": old,
    "wa2.settings": settings,
    "wa2.startup": 1,
    "wa2.read.1001": "AQ==",
  });
  (await db.previewProfile(raw, scenes)).restore();
  expect(db.readAuto()).toEqual({ ...old, scope: "root" });
  expect(db.loadStartup()).toBe(true);
  expect(durable.get("wa2.startup")).toBe("1");
  expect(JSON.parse(db.exportProfileSnapshot()).entries["wa2.settings"]).toEqual({ voiceMix: { "3": 0 } });
  for (const key of ["style", "windowStyle"])
    await expect(db.previewProfile(profile({ "wa2.settings": { [key]: "bad" } }), scenes)).rejects.toThrow();
});
test("corruption, unknown keys, malformed and noncanonical receipts are rejected", async () => {
  const { db, durable } = setup();
  for (const raw of [
    "{",
    exportSave({ ...save, idx: -1 }),
    exportSave({ ...save, bg: "../bad" }),
    " ".repeat(1024 * 1024 + 1),
  ])
    await expect(db.importSave(raw, scenes)).rejects.toThrow();
  for (const entry of [
    { "wa2.resume": save },
    { "wa2.restore.v1": [] },
    { "wa2.profile-revision": "1" },
    ...["AQ", "AR==", "A?==", "A".repeat(4100)].map((value) => ({ "wa2.read.1001": value })),
  ])
    await expect(db.previewProfile(profile(entry), scenes)).rejects.toThrow();
  expect(durable.writes).toBe(0);
});
test("UTF-8 accounts for paired and lone surrogates, old bitsets tolerate whitespace", () => {
  expect(utf8Length("Aé中😀\ud800!\udc00")).toBe(17);
  expect(encodeBase64(decodeBase64(" A Q\n"))).toBe("AQ==");
  for (let i = 0; i < 260; i++) {
    const bytes = Uint8Array.from({ length: i }, (_, j) => j);
    expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
  }
});
