import type { HintSignal } from "../ports/assets.ts";
import { controlsPresenter, type ControlsAction } from "../vm/controls.ts";
import { snapshot } from "../vm/common.ts";
import { appShell, type HostPorts } from "./appShell.ts";
export type * from "./appShell.ts";

export function createApp<S extends HintSignal>(host: HostPorts<S>) {
  const { db } = host;
  const presenter = controlsPresenter(!!host.coarse);
  const readControls = () => presenter.read(db.getInputPrefs());
  const controls = snapshot(readControls());
  const preferences = snapshot({ input: db.getInputPrefs() });
  const off = db.subscribeInputPrefs(() => {
    preferences.update({ input: db.getInputPrefs() });
    controls.update(readControls());
  });
  let disposed = false;
  function send(action: ControlsAction) {
    const state = controls.read();
    if (
      disposed ||
      (action.type === "device" ? state.device === action.device : state[action.type] === action.active)
    )
      return;
    presenter.send(action);
    controls.update(readControls());
  }
  return appShell(host, {
    controls: { read: controls.read, subscribe: controls.subscribe, send },
    preferences: { read: preferences.read, subscribe: preferences.subscribe },
    dispose() {
      disposed = true;
      off();
    },
  });
}
export type AppShell = ReturnType<typeof createApp>;
