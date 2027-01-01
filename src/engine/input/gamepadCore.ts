import type { GameAction } from "../core/actions.ts";
import { buttons, type Command, type Direction, type PadSample, type Reader } from "./types.ts";

export function isDirection(command: Command): command is Direction {
  return command === "up" || command === "down" || command === "left" || command === "right";
}

export function supportsPad(pad: PadSample | null): pad is PadSample {
  return (
    !!pad?.connected &&
    (pad.mapping === "standard" || (pad.mapping === "" && pad.buttons.length >= 10 && pad.axes.length >= 2))
  );
}

/** One sampler per connection. A chord, including a button held on connection,
 * disarms the entire pad until neutral. Never catch up repeats after a stall. */
export function padSampler() {
  let armed = false;
  let stick = false;
  let held: Command | undefined;
  let nextRepeat = 0;
  return (pad: PadSample, now: number) => {
    const x = pad.axes[0] || 0,
      y = pad.axes[1] || 0;
    const strength = Math.max(Math.abs(x), Math.abs(y));
    stick = strength >= (stick || (!armed && !held) ? 0.32 : 0.62);
    let command: Command | undefined;
    if (stick) command = Math.abs(x) > Math.abs(y) ? (x > 0 ? "right" : "left") : y > 0 ? "down" : "up";
    for (let i = 0; i < pad.buttons.length; i++) {
      if (!pad.buttons[i].pressed) continue;
      if (command || !buttons[i]) {
        armed = false;
        held = undefined;
        return;
      }
      command = buttons[i];
    }
    if (!command) {
      armed = true;
      held = undefined;
    } else if (armed) {
      armed = false;
      held = command;
      nextRepeat = now + 450;
      return { command, repeat: false };
    } else if (command !== held) {
      held = undefined;
    } else if (isDirection(command) && now >= nextRepeat) {
      nextRepeat = now + 100;
      return { command, repeat: true };
    }
  };
}

/** One guard per reader binding. A restored prompt has a fresh choices array. */
export interface PadChoiceState {
  armed?: Reader["choices"];
}

export function gamepadAction(
  reader: Reader,
  command: Command,
  pad: PadChoiceState = {},
): GameAction | undefined {
  if (reader.loading || pad.armed !== reader.choices) pad.armed = undefined;
  if (reader.loading || reader.panel) return;
  if (reader.movie) {
    if (command === "confirm" || command === "cancel" || command === "menu") return { type: "movieEnded" };
    return;
  }
  if (reader.hidden) {
    if (command === "confirm" || command === "cancel" || command === "hide") return { type: "advance" };
    return;
  }
  const { choices, selected } = reader;
  if (choices.length && ["auto", "skip", "hide"].includes(command)) return;
  switch (command) {
    case "confirm":
      if (!choices.length) return { type: "advance" };
      if (pad.armed === choices) return { type: "choose", value: choices[selected].value };
      return;
    case "cancel":
      if (reader.auto || reader.skip) return { type: "advance" };
      return { type: "openPanel", panel: "menu" };
    case "menu":
      return { type: "openPanel", panel: "menu" };
    case "log":
      return { type: "openPanel", panel: "history" };
    case "hide":
      return { type: "toggleHide" };
    case "auto":
      return { type: "toggleAuto" };
    case "skip":
      return { type: "toggleSkip" };
    case "pageUp":
      return { type: "previousPage" };
    case "pageDown":
      return { type: "replayVoice" };
    case "help":
      return;
  }
  if (choices.length) {
    if (command === "left" || command === "right") return;
    const index = selected + (command === "up" ? -1 : 1);
    // Up at the first row (or either direction on a sole option) still focuses it.
    pad.armed = choices;
    return { type: "highlight", index: choices[index] ? index : selected, focus: true };
  } else if (reader.line && command === "up") return { type: "openPanel", panel: "history" };
}
