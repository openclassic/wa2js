import { onMounted, onUnmounted } from "vue";
import { installControls } from "../../../platforms/web/input/controller";
import { useShell } from "./app";
import { useViewModel } from "./useViewModel";
export function useControls(open: () => void) {
  const { state: controls, dispatch } = useViewModel(useShell().controls);
  onMounted(() => onUnmounted(installControls(open, dispatch)));
  return { controls, guideChanged: (active: boolean) => dispatch({ type: "guide", active }) };
}
