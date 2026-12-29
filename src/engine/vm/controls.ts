import type { InputPrefs } from "../core/inputPrefs.ts";
import { guideSections } from "../input/prompts.ts";

export type Device = "keyboard" | "mouse" | "touch" | "pen" | "gamepad";
export type ControlsAction =
  | { type: "device"; device: Device }
  | { type: "connected" | "guide"; active: boolean };
export interface ControlsVM {
  readonly device: Device;
  readonly connected: boolean;
  readonly guide: boolean;
  readonly sections: readonly (readonly [string, readonly (readonly [string, string])[]])[];
}

// Connecting alone must never change focus or the active input modality.
export function controlsPresenter(coarse: boolean) {
  let last: Exclude<Device, "gamepad"> = coarse ? "touch" : "mouse";
  let device: Device = last,
    connected = false,
    guide = false;
  return {
    send(action: ControlsAction) {
      if (action.type === "device") {
        device = action.device;
        if (device !== "gamepad") last = device;
      } else if (action.type === "guide") guide = action.active;
      else {
        connected = action.active;
        if (!connected) device = last;
      }
    },
    read(prefs: InputPrefs): ControlsVM {
      return {
        device,
        connected,
        guide,
        sections: guideSections(coarse, prefs),
      };
    },
  };
}
