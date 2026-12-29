import type { GameSession } from "../core/session.ts";
import type { GameAction } from "../core/actions.ts";

export function frameFlags(game: GameSession, hidden: boolean, obscured: boolean) {
  return { paused: game.loading || hidden || !!game.panel || obscured, readingBlocked: obscured };
}
export function permitsAction(game: GameSession, action: GameAction, modal: boolean) {
  if (action.type === "stopHeldSkip" || action.type === "reducedMotion") return true;
  if (modal || game.loading) return false;
  if (game.movie) return action.type === "movieEnded";
  if (game.panel)
    return [
      "save",
      "restoreSave",
      "quickSave",
      "quickLoad",
      "closePanel",
      "openPanel",
      "rewind",
      "readOffset",
    ].includes(action.type);
  return !game.hidden || ["advance", "toggleHide", "readOffset"].includes(action.type);
}
