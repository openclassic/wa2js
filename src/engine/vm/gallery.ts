import type { Persistence } from "../persistence/index.ts";
import type { Chapter } from "../persistence/gallery.ts";
import { assetScope, movieUrl, type Manifest } from "../core/media.ts";
import { extraSeries } from "../core/extras.ts";
import type { MusicPosition } from "../core/sound.ts";
import type { SoundPlayback } from "../ports/audio.ts";
import { snapshot } from "./common.ts";
export interface MusicRoom extends Pick<SoundPlayback, "playBgm"> {
  bgmClock(): { position: MusicPosition; duration: number } | undefined;
  stopBgmNow(): void;
  setBgmDuck(value: boolean): void;
}
export const categories = [
  ["cg", "CG"],
  ["scenes", "背景鉴赏"],
  ["music", "音乐"],
  ["movies", "影片"],
  ["extras", "追加"],
  ["replay", "场景回放"],
] as const;
type Category = (typeof categories)[number][0];
type Track = ReturnType<Persistence["gallery"]>["music"][number];
export type GalleryAction =
  | { type: "category"; id: Category }
  | { type: "chapter"; id: Chapter }
  | { type: "search"; text: string }
  | { type: "music"; id: number }
  | { type: "toggle" | "stop" | "tick" | "back" }
  | { type: "next"; delta: number }
  | { type: "movie"; src: string | null }
  | { type: "view"; index: number | null };
export function galleryModel(db: Persistence, m: Manifest, audio: MusicRoom, active = () => true) {
  const saved = db.readAuto();
  let chapter: Chapter = saved && assetScope(m, saved.scene) === "root" ? "root" : "ic";
  let category: Category = "cg",
    query = "",
    zoom: number | null = null,
    film: string | null = null;
  const movies = [
    { name: "启动影片", src: movieUrl(m, 0) },
    { name: "游戏开场", src: movieUrl(m, 10) },
  ].filter((x) => x.src);
  let shelf = db.gallery(m, chapter);
  const visited = db.replayGroups(m);
  const visitedCount = visited.reduce((count, group) => count + group.scenes.length, 0);
  function list() {
    const term = query.trim().toLowerCase();
    return {
      total: shelf.music.length,
      term,
      chapter,
      category,
      query,
      extras: extraSeries[chapter === "ic" ? 0 : 1],
      pictures: (category === "cg" ? shelf.cg : shelf.scenes).filter((p) =>
        (p.name + " " + p.id).toLowerCase().includes(term),
      ),
      music: filteredMusic(),
      groups:
        category === "replay" && term
          ? visited
              .map(({ name, scenes }) => ({
                name,
                scenes: scenes.filter(({ id, title }) =>
                  [id, title, name].some((value) => value.toLowerCase().includes(term)),
                ),
              }))
              .filter((group) => group.scenes.length)
          : visited,
    };
  }
  let track: Track | undefined,
    paused = false,
    clock: ReturnType<MusicRoom["bgmClock"]>;
  function transport() {
    return { track, paused, clock, number: shelf.music.indexOf(track ?? filteredMusic()[0]) + 1 };
  }
  function filteredMusic() {
    const term = query.trim().toLowerCase();
    // The padded display number also contains the unpadded ID.
    return shelf.music.filter((t) => t.name.toLowerCase().includes(term));
  }
  function viewer() {
    return { zoom, film };
  }
  const state = snapshot({
    ...list(),
    ...viewer(),
    ...transport(),
    movies,
    visitedCount,
  });
  function stop() {
    if (track) audio.stopBgmNow();
    track = undefined;
    clock = undefined;
    paused = false;
  }
  function play(t?: Track, resume = false) {
    if (!t) return;
    track = t;
    paused = false;
    audio.playBgm(t.url, 0, t.tail, true, 1, resume ? clock?.position : undefined);
    clock = audio.bgmClock();
  }
  let live = true;
  function send(a: GalleryAction) {
    if (!live || !active()) return false;
    const { music, pictures } = state.read();
    switch (a.type) {
      case "back":
        if (film) {
          film = null;
          audio.setBgmDuck(false);
        } else if (zoom !== null) zoom = null;
        else if (query) {
          query = "";
          state.update({ ...list(), ...transport() });
          return true;
        } else return false;
        break;
      case "view":
        if (a.index === null || pictures[a.index]) zoom = a.index;
        break;
      case "movie":
        if (!a.src || movies.some((x) => x.src === a.src)) {
          film = a.src;
          audio.setBgmDuck(!!film);
        }
        break;
      case "search":
        query = a.text;
        zoom = null;
        state.update({ ...list(), ...viewer(), ...transport() });
        return true;
      case "chapter":
      case "category":
        if (a.type === "chapter") {
          chapter = a.id;
          shelf = db.gallery(m, chapter);
        } else category = a.id;
        stop();
        query = "";
        zoom = null;
        state.update({ ...list(), ...viewer(), ...transport() });
        return true;
      default: {
        if (category !== "music") return false;
        const current = track ?? music[0];
        switch (a.type) {
          case "music":
            play(music.find((t) => t.id === a.id));
            break;
          case "next": {
            const i = music.indexOf(current);
            play(
              music[
                i < 0 ? (a.delta > 0 ? 0 : music.length - 1) : (i + a.delta + music.length) % music.length
              ],
            );
            break;
          }
          case "toggle":
            if (!track || paused) play(current, paused);
            else {
              clock = audio.bgmClock();
              audio.stopBgmNow();
              paused = true;
            }
            break;
          case "tick":
            if (!track || paused) return false;
            clock = audio.bgmClock();
            if (!clock) track = undefined;
            break;
          case "stop":
            stop();
        }
        state.update(transport());
        return true;
      }
    }
    state.update(viewer());
    return true;
  }
  return {
    read: state.read,
    subscribe: state.subscribe,
    send,
    dispose() {
      if (!live) return;
      live = false;
      stop();
      if (film) audio.setBgmDuck(false);
    },
  };
}
export type GalleryVM = ReturnType<ReturnType<typeof galleryModel>["read"]>;
