import { routeInput } from "../../../engine/input/routeInput";
import type { GameAction } from "../../../engine/core/actions";
import type { GameSession } from "../../../engine/core/session";
import { getInputPrefs } from "./input";

type Reader = Pick<GameSession, "loading" | "movie" | "panel" | "hidden" | "choices" | "selected">;

/** Physical key bindings, including native focus and non-selecting paging guards. */
export function bindGameKeys(reader: Reader, dispatch: (action: GameAction) => void) {
  function onKey(e: KeyboardEvent) {
    if (
      document.querySelector("dialog[open]") ||
      e.repeat ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.isComposing ||
      e.defaultPrevented
    )
      return;
    if (
      e.key !== "Escape" &&
      e.target instanceof HTMLElement &&
      (e.target.isContentEditable || e.target.matches("select,input,textarea"))
    )
      return;
    const action = routeInput(reader, getInputPrefs().keys, {
      key: e.key,
      button: e.target instanceof HTMLButtonElement,
      overlay: !!document.querySelector(".overlay, .controls-guide[open]"),
      blockEscape:
        e.key === "Escape" && !!document.querySelector(".overlay:not(.menu-overlay):not(.backlog-overlay)"),
    });
    if (!action) return;
    if (action === "fullscreen") {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void document.documentElement.requestFullscreen();
      return;
    }
    if (action === "consume") return e.preventDefault();
    if (action.type !== "toggleAuto" && action.type !== "toggleHide" && action.type !== "toggleSkip")
      e.preventDefault();
    dispatch(action);
  }
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}
