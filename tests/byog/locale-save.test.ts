import { expect, test } from "vite-plus/test";
import { createPersistence, type Scenario, type SaveBlob } from "../../src/engine";
import { GameSession } from "../../src/engine/core/session";
import { cursorAt } from "../../src/engine/core/save";
import { exportSave } from "../../src/engine/persistence/saveSchema";
import { manifest, save, setup } from "../portable/memory";

const scene = "5000";
const locales = { zh: "scripts/root", ja: "locales/ja" };
// Match 5000:49's three Chinese stops and two Japanese stops followed by whitespace.
const banks = {
  zh: ",名字,对白,1. 选择,甲\\k乙\\k丙",
  ja: ",名前,台詞,1. 選択,最初の段落\\k最後の段落\\k  ",
};
const program: Scenario = {
  entry: { 0: 0 },
  ops: [
    { t: "speaker", token: 1 },
    { t: "line", token: 2 },
    { t: "choice", options: [{ token: 3, lock: 0, flag: 99 }] },
    ...Array.from({ length: 46 }, () => ({ t: "speaker" as const, token: 0 })),
    { t: "line", token: 4 },
  ],
  pages: { 49: { novel: true, before: [] } },
};
function stop(idx: number): SaveBlob {
  return { ...save, scene, idx, cursor: cursorAt(program.ops[idx]) };
}
function session() {
  return new GameSession({
    manifest: { ...manifest, lang: "zh", locales },
    loadScene: (id) => ({ id, program, txt: banks.zh, banks }),
  });
}
function storage() {
  return createPersistence(setup().port, () => ({
    locales,
    readProgram: async () => program,
    async readScript(path) {
      if (path === "data/scripts/root/5000.txt") return banks.zh;
      if (path === "data/locales/ja/5000.txt") return banks.ja;
      throw Error("Unexpected script");
    },
    cancel() {},
  }));
}

test("Japanese save and profile round-trip choice, speaker, text and novel offset together", async () => {
  const db = storage();
  const game = session();
  await game.start(scene);
  game.setLocale("ja");
  game.tick(500);
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "choose", value: 1 });
  game.tick(500);
  game.dispatch({ type: "advance" });
  game.dispatch({ type: "readOffset", offset: 9 });
  const point: SaveBlob = JSON.parse(exportSave(game.captureSave()!)).save;
  expect(point).toMatchObject({ idx: 49, paragraph: 1, readOffset: 9 });
  const [line, choice] = point.history!;
  expect(line).toMatchObject({ text: "台詞", speaker: "名前" });
  expect(choice.text).toBe("▶ 選択");
  const read = (s: SaveBlob) => db.importSave(exportSave(s), [scene]);
  expect(await read(point)).toEqual(point);
  expect(db.writeSave(1, point)).toBe(true);
  const raw = await db.backupProfile([scene]);
  const other = storage();
  (await other.previewProfile(raw, [scene])).restore();
  expect(other.readSave(1)).toEqual(point);
  for (const row of [
    { ...line, speaker: "名字" },
    { ...line, text: "台詞!" },
    { ...choice, text: "▶ forged" },
  ])
    await expect(read({ ...point, history: [row] })).rejects.toThrow();
  await expect(read({ ...point, readOffset: 99 })).rejects.toThrow();
  await expect(other.previewProfile(raw.replace("台詞", "forged"), [scene])).rejects.toThrow();
});

test("5000:49 switching ZH to JA keeps the last novel backlog row aligned with the passage", async () => {
  const game = session();
  await game.start(scene, { ...stop(49), paragraph: 2 });
  expect(game.log.at(-1)?.text).toBe("丙");
  game.setLocale("ja");
  expect(game.line?.excerpt).toBe("最後の段落");
  expect(game.log.at(-1)?.text).toBe(game.line?.excerpt);
});
