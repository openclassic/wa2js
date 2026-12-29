import type { GameSession } from "../core/session.ts";
import type { PlayVM, PlayStatus, HistoryItem } from "../vm/play.ts";
import { clone } from "../core/clone.ts";
import type { Settings } from "../persistence/settings.ts";

export function playPresenter(playId: number, start: string, replay: boolean) {
  let source: GameSession["line"] = null,
    line: PlayVM["line"] = null;
  let choices: GameSession["choices"] | undefined, rows: GameSession["rows"] | undefined;
  let options: Pick<PlayVM, "choices" | "rows"> = { choices: [], rows: [] };
  let backlog: HistoryItem[] | null = null;
  let currentStop: PlayVM["currentStop"] = null;
  let prefs: Settings | undefined, snapshot: Settings;
  return (
    game: GameSession,
    status: PlayStatus,
    settings: Settings,
    lineId: number,
    movie: PlayVM["movie"],
    card?: { stamp?: string },
  ): PlayVM => {
    const { panel, selected, hidden, auto, skip, loading, liveText, endCard, calendar, held, reduced } = game;
    if (prefs !== settings) {
      prefs = settings;
      snapshot = clone(settings);
    }
    if (source !== game.line) {
      source = game.line;
      line = clone(source);
    }
    if (choices !== game.choices || rows !== game.rows) {
      choices = game.choices;
      rows = game.rows;
      options = clone({ choices, rows });
    }
    if (panel !== "history") backlog = null;
    else
      backlog ??= game.log
        .slice(-200)
        .reverse()
        .map((entry, i) => {
          const point = game.points.get(entry);
          return {
            ...entry,
            index: game.log.length - 1 - i,
            rewind: point ? (point.cursor?.kind === "choice" ? "choice" : "line") : undefined,
          };
        });
    if (!panel || panel === "history") currentStop = null;
    else currentStop ??= clone(game.currentStop);
    const blocked = !!(status.request || panel || movie?.active || endCard);
    return {
      ...status,
      ...options,
      playId,
      scene: game.runner?.scene ?? start,
      lineId,
      line,
      panel,
      selected,
      hidden,
      auto,
      skip,
      loading,
      liveText,
      endCard,
      calendar: clone(calendar),
      held: clone(held),
      reduced,
      replay,
      canReplay: !!game.sound.voice0?.url,
      blocked,
      wakeLockWanted: auto && !hidden && !blocked,
      toolbar: {
        visible: !replay && !hidden && !panel && !endCard && !card && !movie?.active,
      },
      movie: clone(movie),
      stamp: card?.stamp,
      backlog,
      currentStop,
      settings: snapshot,
    };
  };
}
