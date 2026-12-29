import type { GameAction } from "../core/actions.ts";
import type { InputPrefs } from "../core/inputPrefs.ts";
import type { Reader } from "./types.ts";

export function routeInput(
  reader: Pick<Reader, "loading" | "movie" | "hidden" | "panel" | "choices" | "selected">,
  keys: InputPrefs["keys"],
  input: { key: string; button: boolean; overlay: boolean; blockEscape: boolean },
): GameAction | "fullscreen" | "consume" | undefined {
  if (reader.loading || reader.movie) return;
  const key = input.key.toLowerCase();
  if (reader.hidden) {
    if (key === keys.hide || [" ", "Enter", "Escape", "ArrowRight"].includes(input.key))
      return { type: "advance" };
    return;
  }
  const backlog = reader.panel === "history";
  if (input.key !== "Escape" && (reader.panel || input.overlay) && !(backlog && key === keys.log)) return;
  if (key === keys.log) return backlog ? { type: "closePanel" } : { type: "openPanel", panel: "history" };
  if (key === keys.quickSave || key === keys.quickLoad)
    return { type: key === keys.quickSave ? "quickSave" : "quickLoad" };
  if (input.key === "PageUp") return { type: "previousPage" };
  const { choices, selected } = reader;
  if (choices.length && input.key === "PageDown") return "consume";
  if (choices.length && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(input.key)) {
    const index = selected + (input.key === "ArrowUp" ? -1 : input.key === "ArrowDown" ? 1 : 0);
    return index !== selected && choices[index] ? { type: "highlight", index, focus: true } : "consume";
  }
  if ([" ", "Enter", "ArrowRight", "PageDown"].includes(input.key)) {
    if (input.button) return;
    return choices.length ? { type: "choose", value: choices[selected].value } : { type: "advance" };
  }
  if (key === keys.fullscreen) return "fullscreen";
  if (key === keys.auto) return { type: "toggleAuto" };
  if (key === keys.hide) return { type: "toggleHide" };
  if (key === keys.skip) return { type: "toggleSkip" };
  if (input.key === "Escape" && !input.blockEscape)
    return reader.panel ? { type: "closePanel" } : { type: "openPanel", panel: "menu" };
}
