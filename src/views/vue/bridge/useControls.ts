import { onMounted, onUnmounted, shallowRef, watch } from "vue";
import { installControls } from "../../../platforms/web/input/controller";
import { controlsPresenter, type ControlsAction } from "../../../engine/vm/controls";
import { useInputPrefs } from "./useInputPrefs";
export function useControls(open: () => void) {
  const prefs = useInputPrefs();
  const presenter = controlsPresenter(window.matchMedia("(pointer: coarse)").matches);
  const state = shallowRef(presenter.read(prefs.value));
  const refresh = () => {
    state.value = presenter.read(prefs.value);
  };
  watch(prefs, refresh);
  function send(action: ControlsAction) {
    if (
      action.type === "device"
        ? state.value.device === action.device
        : state.value[action.type] === action.active
    )
      return;
    presenter.send(action);
    refresh();
  }
  onMounted(() => onUnmounted(installControls(open, send)));
  return { controls: state, guideChanged: (active: boolean) => send({ type: "guide", active }) };
}
