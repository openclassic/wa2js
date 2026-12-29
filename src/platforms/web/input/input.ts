import {
  INPUT_KEY,
  defaultInputs,
  inputPrefs,
  isInputPrefs,
  type InputPrefs,
} from "../../../engine/core/inputPrefs.ts";

function load(): InputPrefs {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(INPUT_KEY) ?? "null");
    return inputPrefs(data) ?? defaultInputs;
  } catch {
    return defaultInputs;
  }
}

let prefs = load();
const listeners = new Set<() => void>();
function publish(value: InputPrefs) {
  prefs = value;
  listeners.forEach((fn) => fn());
}
function sync(e: StorageEvent) {
  if (e.key === INPUT_KEY || e.key === null) publish(load());
}
function syncHostImport(e: Event) {
  const detail = (e as CustomEvent<{ kind?: string }>).detail;
  if (detail?.kind === "import") publish(load());
}
export function reloadInputPrefs() {
  publish(load());
}
export function subscribeInputPrefs(fn: () => void) {
  if (!listeners.size) {
    window.addEventListener("storage", sync);
    window.addEventListener("wa2:storage-change", syncHostImport);
  }
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      window.removeEventListener("storage", sync);
      window.removeEventListener("wa2:storage-change", syncHostImport);
    }
  };
}
export const getInputPrefs = () => prefs;
export function saveInputPrefs(next: InputPrefs) {
  if (!isInputPrefs(next)) return false;
  publish(next);
  try {
    localStorage.setItem(INPUT_KEY, JSON.stringify(next));
    if (
      typeof window !== "undefined" &&
      typeof window.dispatchEvent === "function" &&
      typeof CustomEvent !== "undefined"
    ) {
      window.dispatchEvent(
        new CustomEvent("wa2:storage-change", {
          detail: { kind: "settings", key: INPUT_KEY, timestamp: Date.now() },
        }),
      );
    }
    return true;
  } catch {
    return false;
  }
}
