import { inject, shallowRef, onUnmounted } from "vue";
import { shellKey } from "./app";
import { getInputPrefs, subscribeInputPrefs } from "../../../platforms/web/input/input";

export function useInputPrefs() {
  const binding = inject(shellKey, null)?.preferences;
  const read = () => binding?.read().input ?? getInputPrefs();
  const prefs = shallowRef(read());
  onUnmounted(
    (binding?.subscribe ?? subscribeInputPrefs)(() => {
      prefs.value = read();
    }),
  );
  return prefs;
}
