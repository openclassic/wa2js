import type { StoragePort } from "../ports/storage.ts";
import { defaultSessionSettings, type SessionSettings } from "../core/session.ts";
import { validMix, type VoiceMix } from "../core/voiceMix.ts";
import { SET_KEY } from "./keys.ts";
import { INPUT_KEY, defaultInputs, inputPrefs, isInputPrefs, type InputPrefs } from "../core/inputPrefs.ts";
export interface Settings extends SessionSettings {
  bgm: number;
  se: number;
  voice: number;
  textSize: number;
  fontFamily: "sans" | "serif";
  lineSpacing: number; // percentage of the current orientation's line height
  dialogOpacity: number; // horizontal dialogue panel, percent
  voiceMix: VoiceMix;
}

export const DEFAULT_SETTINGS: Settings = {
  bgm: 1,
  se: 1,
  voice: 1,
  ...defaultSessionSettings,
  locale: "zh",
  textSize: 100,
  fontFamily: "sans",
  lineSpacing: 100,
  dialogOpacity: 90,
  voiceMix: {},
};

function volumeSettings(saved: Partial<Settings>) {
  const level = (key: "bgm" | "voice" | "se") => {
    const n = saved[key];
    return typeof n === "number" && n >= 0 && n <= 1 ? n : DEFAULT_SETTINGS[key];
  };
  return {
    bgm: level("bgm"),
    voice: level("voice"),
    se: level("se"),
    voiceMix: validMix(saved.voiceMix) ? saved.voiceMix : {},
  };
}

export function createSettings({ durable, changed: notifyStorageChange }: StoragePort) {
  function loadSettings(): Settings {
    try {
      const raw = durable.get(SET_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        const percent = (value: unknown, min: number, max: number, fallback: number) =>
          typeof value === "number" && Number.isFinite(value)
            ? Math.max(min, Math.min(max, Math.round(value)))
            : fallback;
        return {
          ...volumeSettings(saved),
          locale: saved.locale === "ja" ? "ja" : "zh",
          textSpeed: saved.textSpeed ?? DEFAULT_SETTINGS.textSpeed,
          autoDelay: saved.autoDelay ?? DEFAULT_SETTINGS.autoDelay,
          skipUnread: saved.skipUnread === true,
          timedDialogue: saved.timedDialogue !== false,
          textSize: percent(saved.textSize, 90, 150, DEFAULT_SETTINGS.textSize),
          fontFamily: saved.fontFamily === "serif" ? "serif" : DEFAULT_SETTINGS.fontFamily,
          lineSpacing: percent(saved.lineSpacing, 90, 150, DEFAULT_SETTINGS.lineSpacing),
          dialogOpacity: percent(saved.dialogOpacity, 40, 100, DEFAULT_SETTINGS.dialogOpacity),
        };
      }
    } catch {
      /* ignore */
    }
    return { ...DEFAULT_SETTINGS, voiceMix: {} };
  }

  function saveSettings(s: Settings) {
    try {
      durable.set(SET_KEY, JSON.stringify({ ...s, ...volumeSettings(s) }));
      notifyStorageChange("settings", SET_KEY);
      return true;
    } catch {
      return false;
    }
  }

  const startup = "wa2.startup";
  function loadStartup() {
    try {
      return durable.get(startup) === "1";
    } catch {
      return false;
    }
  }
  function saveStartup(value: boolean) {
    durable.set(startup, value ? "1" : "0");
    notifyStorageChange("settings", startup);
  }
  function load(): InputPrefs {
    try {
      const data: unknown = JSON.parse(durable.get(INPUT_KEY) ?? "null");
      return inputPrefs(data) ?? defaultInputs;
    } catch {
      return defaultInputs;
    }
  }

  let prefs: InputPrefs | undefined;
  const listeners = new Set<() => void>();
  function publish(value: InputPrefs) {
    prefs = value;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        /* A view failure cannot interrupt profile replacement. */
      }
    }
  }

  function reloadInputPrefs() {
    publish(load());
  }
  function subscribeInputPrefs(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }
  const getInputPrefs = () => (prefs ??= load());
  function saveInputPrefs(next: InputPrefs) {
    if (!isInputPrefs(next)) return false;
    publish(next);
    try {
      durable.set(INPUT_KEY, JSON.stringify(next));
      notifyStorageChange("settings", INPUT_KEY);
      return true;
    } catch {
      return false;
    }
  }

  return {
    loadSettings,
    saveSettings,
    loadStartup,
    saveStartup,
    reloadInputPrefs,
    subscribeInputPrefs,
    getInputPrefs,
    saveInputPrefs,
  };
}
