import type { HistoryItem } from "./play.ts";
import type { AudioPort } from "../ports/audio.ts";
import { snapshot } from "./common.ts";
export type HistoryAction =
  | { type: "search"; query: string; filter: string }
  | { type: "play"; id?: number }
  | { type: "stop" };
const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
export function historyModel(
  lines: readonly HistoryItem[],
  audio: Pick<AudioPort<never>, "replayVoice" | "stopReplay">,
  supported: boolean,
) {
  const rows = lines.slice(0, 200).map((line, id) => ({
    line,
    id,
    point: line.rewind,
    text: normalize((line.speaker ?? "") + " " + line.text),
    replay: !!line.voice && supported,
  }));
  const speakers = Array.from(new Set(rows.flatMap(({ line }) => (line.speaker ? [line.speaker] : []))));
  function search(query: string, filter: string) {
    const terms = normalize(query).trim().split(/\s+/);
    const matches = rows.filter(({ line, point, text }) => {
      if (filter === "voice" && !line.voice) return false;
      if (filter === "rewind" && !point) return false;
      if (filter === "choice" && point !== "choice") return false;
      if (filter.startsWith("who:") && line.speaker !== filter.slice(4)) return false;
      return terms.every((t) => text.includes(t));
    });
    return {
      matches,
      voiced: matches.filter((r) => r.line.voice),
      canRewind: matches.filter((r) => r.point).length,
    };
  }
  const idle = { playing: null as number | null, continuous: false, failed: false };
  const state = snapshot({ speakers, ...search("", "all"), ...idle });
  let generation = 0,
    live = true;
  function stop() {
    generation++;
    audio.stopReplay();
    state.update(idle);
  }
  async function play(id?: number) {
    const s = state.read(),
      stopping = id === undefined ? s.continuous : s.playing === id;
    stop();
    if (stopping) return;
    const token = generation;
    const queue = id === undefined ? [...s.voiced].reverse() : s.matches.filter((r) => r.id === id);
    for (const row of queue) {
      if (!row.replay || !row.line.voice) continue;
      state.update({ playing: row.id, continuous: id === undefined });
      const result = await audio.replayVoice(row.line.voice).catch(() => "failed");
      if (token !== generation) return;
      if (result !== "ended") {
        state.update({ ...idle, failed: result === "failed" });
        return;
      }
    }
    state.update(idle);
  }
  return {
    read: state.read,
    subscribe: state.subscribe,
    send(a: HistoryAction) {
      if (!live) return;
      if (a.type === "play") void play(a.id);
      else {
        stop();
        if (a.type === "search") state.update(search(a.query, a.filter));
      }
    },
    dispose() {
      if (!live) return;
      live = false;
      stop();
    },
  };
}
export type HistoryVM = ReturnType<ReturnType<typeof historyModel>["read"]>;
