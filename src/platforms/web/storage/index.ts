import { setChoiceNonce } from "../input/browserBack.ts";
import {
  StorageError,
  type KeyValuePort,
  type StoragePort,
  type StorageChangeDetail,
  type StorageChangeKind,
} from "../../../engine/ports/storage.ts";
import { thumbnails } from "./thumbnails.ts";
export type { StorageChangeDetail, StorageChangeKind };

function access<T>(run: () => T) {
  try {
    return run();
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    throw new StorageError(
      name === "QuotaExceededError"
        ? "quota"
        : name === "SecurityError" || name === "NotAllowedError"
          ? "denied"
          : name === "ReferenceError"
            ? "unavailable"
            : "io",
    );
  }
}
function kv(storage: () => Storage): KeyValuePort {
  return {
    get: (key) => access(() => storage().getItem(key)),
    set: (key, value) => access(() => storage().setItem(key, value)),
    remove: (key) => access(() => storage().removeItem(key)),
    keys: () =>
      access(() => {
        const db = storage();
        const keys: string[] = [];
        for (let i = 0; i < db.length; i++) {
          const key = db.key(i);
          if (key !== null) keys.push(key);
        }
        return keys;
      }),
  };
}
export const tab = kv(() => sessionStorage);
export function onExternal(fn: (event: StorageEvent) => void) {
  window.addEventListener("storage", fn);
  return () => window.removeEventListener("storage", fn);
}
export function onChange(fn: (detail: StorageChangeDetail) => void) {
  const listener = (event: Event) => fn((event as CustomEvent<StorageChangeDetail>).detail);
  window.addEventListener("wa2:storage-change", listener);
  return () => window.removeEventListener("wa2:storage-change", listener);
}
export function notifyStorageChange(kind: StorageChangeKind, key: string | null = null) {
  if (
    typeof window === "undefined" ||
    typeof window.dispatchEvent !== "function" ||
    typeof CustomEvent === "undefined"
  )
    return;
  window.dispatchEvent(
    new CustomEvent<StorageChangeDetail>("wa2:storage-change", {
      detail: { kind, key, timestamp: Date.now() },
    }),
  );
}
export const webStorage: StoragePort = {
  durable: kv(() => localStorage),
  tab,
  thumbnails,
  changed: notifyStorageChange,
  subscribe(change, hide) {
    if (typeof window === "undefined" || !window.addEventListener) return () => {};
    const off = onExternal((event) => change(event.key));
    window.addEventListener("pagehide", hide);
    return () => {
      off();
      window.removeEventListener("pagehide", hide);
    };
  },
  now: () => new Date().toISOString(),
  randomBytes: (size) => crypto.getRandomValues(new Uint8Array(size)),
  navigation: () =>
    (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type,
  choiceNonce: () => history.state?.__wa2Choice,
  setChoiceNonce,
};
