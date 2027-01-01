import { expect, test, vi } from "vite-plus/test";
import { bgmName } from "../../src/engine/data/bgmTitles";
import { galleryModel } from "../../src/engine/vm/gallery";
import { loadScene, manifest } from "../helpers/headlessHarness";
import { setup } from "../portable/memory";

function room(...visited: string[]) {
  const { db, durable } = setup();
  for (const id of visited) durable.set("wa2.read." + id, "AQ==");
  return galleryModel(db, manifest, {
    playBgm() {},
    stopBgmNow() {},
    setBgmDuck() {},
    bgmClock: () => undefined,
  });
}

test("sample and visited backgrounds use the same label and are searchable by label or ID", () => {
  const { db } = setup();
  expect(db.gallery(manifest, "root").scenes.map((p) => p.name)).toEqual(["背景 100700", "背景 101300"]);
  expect(db.gallery(manifest, "ic").scenes.map((p) => p.name)).toEqual(["背景 100101", "背景 100401"]);
  db.rememberArtwork("ic", "assets/bgs/bak/b103103.png");
  expect(db.gallery(manifest, "ic").scenes[2].name).toBe("背景 103103");
  const vm = room();
  vm.send({ type: "category", id: "scenes" });
  for (const text of ["背景 100401", "B100401"]) {
    vm.send({ type: "search", text });
    expect(vm.read().pictures.map((p) => p.id)).toEqual(["b100401"]);
  }
});

test("Music Room passes every track to playback in manifest order within its chapter", () => {
  const playBgm = vi.fn();
  const vm = galleryModel(setup().db, manifest, {
    playBgm,
    stopBgmNow() {},
    setBgmDuck() {},
    bgmClock: () => undefined,
  });
  vm.send({ type: "category", id: "music" });
  for (const id of ["ic", "root"] as const) {
    vm.send({ type: "chapter", id });
    const tracks = manifest.sound.bgm[id];
    expect(vm.read().music.map((t) => t.id)).toEqual(Object.keys(tracks).map(Number));
    for (const track of vm.read().music) {
      const [intro, tail] = tracks[track.id].map((stem) => `assets/audio/bgm/${id}/${stem}.ogg`);
      vm.send({ type: "music", id: track.id });
      expect(playBgm).toHaveBeenLastCalledWith(intro, 0, tail, true, 1, undefined);
    }
  }
  vm.dispose();
});

test("music lookup, fallback, title and numeric filters share the transport label", () => {
  expect(bgmName(28)).toBe("028 · 深愛");
  expect(bgmName(999)).toBe("曲目 999");
  expect(bgmName(65)).toBe("065 · closing");
  const vm = room();
  vm.send({ type: "category", id: "music" });
  for (const text of ["31", "031", " eXTENDED wINTeR "]) {
    vm.send({ type: "search", text });
    expect(vm.read().music.map((t) => t.id)).toEqual([31]);
  }
  vm.send({ type: "toggle" });
  expect(vm.read().track?.name).toBe("031 · Extended Winter");
});

test("replay searches visited scenes only, across dates, routes, IDs, extras and groups", () => {
  const vm = room("1002", "2001", "2301", "3014_2", "5102");
  vm.send({ type: "category", id: "replay" });
  for (const [text, ids] of Object.entries({
    "10月": ["1002"],
    cc: ["2001", "2301"],
    小春线: ["2301"],
    "3014_": ["3014_2"],
    第二章: ["5102"],
    "2302": [],
    cOdA: ["3014_2"],
  })) {
    vm.send({ type: "search", text });
    expect(vm.read().visitedCount).toBe(5);
    expect(vm.read().groups.flatMap((g) => g.scenes.map((s) => s.id))).toEqual(ids);
  }
  vm.send({ type: "back" });
  expect(vm.read().groups[1].scenes.map((s) => s.title)).toEqual(["11月24日", "小春线 · 12月25日"]);
  expect(vm.read().groups[2].scenes[0].title).toBe("1月27日");
});

test("all playable scenes have structural labels independent of history", () => {
  const ids = manifest.scripts.root.filter((id) => /^[1235]/.test(id));
  const groups = room(...ids).read().groups;
  expect(groups.flatMap((g) => g.scenes)).toHaveLength(ids.length);
  for (const group of groups)
    for (const scene of group.scenes) {
      expect(["", group.name, "本篇", "短篇"]).not.toContain(scene.title);
      for (const op of loadScene(scene.id).program.ops) {
        if (op.t !== "effect" || op.rec.ev !== "cal") continue;
        expect(scene.title).toContain(op.rec.m + "月" + op.rec.d + "日");
        break;
      }
    }
});
