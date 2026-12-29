import { ref, onUnmounted } from "vue";
import { onExternal } from "../../../platforms/web/storage";
import { readQuick } from "../../../platforms/web/runtime";
export { trapTab } from "../../../platforms/web/input/focus";
export type { LibraryProps } from "../../../output/ui/saveLibraryProps";
export function useQuickSlot() {
  const hasQuick = ref(false);
  const refresh = () => {
    hasQuick.value = !!readQuick();
  };
  onUnmounted(onExternal(refresh));
  return { hasQuick, refresh };
}
