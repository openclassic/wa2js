import { defaultInputs, shortcuts, type Shortcut, type InputPrefs } from "../core/inputPrefs.ts";
import { DEFAULT_SETTINGS, type Settings } from "../persistence/settings.ts";
import type { Persistence } from "../persistence/index.ts";
import { soundUrl, voiceUrl, type Manifest } from "../core/media.ts";
import type { AudioPort } from "../ports/audio.ts";
export const tabs = ["阅读与显示", "文字与播放", "声音", "操作"] as const;
const defaults = [
  ["fontFamily", "textSize", "lineSpacing", "dialogOpacity"],
  ["textSpeed", "autoDelay", "timedDialogue", "skipUnread"],
  ["bgm", "voice", "se"],
] as const;
export function bindKey(prefs: InputPrefs, action: Shortcut, key: string) {
  const conflict = shortcuts.find((other) => other !== action && prefs.keys[other] === key);
  const keys = { ...prefs.keys, [action]: key };
  if (conflict) keys[conflict] = prefs.keys[action];
  return { next: { ...prefs, keys }, conflict };
}
export type OptionsVM = Readonly<{
  settings: Settings;
  dirty: boolean;
  inputDirty: boolean;
  tab: number;
  audioSupported: boolean;
}>;
export type OptionsAction =
  | { type: "change"; patch: Partial<Settings> }
  | { type: "input"; prefs: InputPrefs }
  | { type: "tab"; index: number }
  | { type: "reset"; detail: boolean }
  | { type: "retry" | "import" }
  | { type: "sample"; kind: "se" | "voice" };
export function optionsModel(db: Persistence, audio: AudioPort<never>): OptionsVM {
  return {
    settings: db.loadSettings(),
    dirty: false,
    inputDirty: false,
    tab: 0,
    audioSupported: audio.facts().supported,
  };
}
export function updateOptions(
  db: Persistence,
  audio: AudioPort<never>,
  manifest: Manifest | null,
  s: OptionsVM,
  a: OptionsAction,
): Partial<OptionsVM> {
  const change = (patch: Partial<Settings>) => {
    const settings = { ...s.settings, ...patch };
    return { settings, dirty: !db.saveSettings(settings) };
  };
  switch (a.type) {
    case "change":
      return change(a.patch);
    case "input":
      return { inputDirty: !db.saveInputPrefs(a.prefs) };
    case "tab":
      return tabs[a.index] ? { tab: a.index } : {};
    case "reset":
      return s.tab === 3
        ? { inputDirty: !db.saveInputPrefs(defaultInputs) }
        : change(
            a.detail
              ? { voiceMix: {} }
              : Object.fromEntries(defaults[s.tab].map((k) => [k, DEFAULT_SETTINGS[k]])),
          );
    case "retry":
      return {
        dirty: s.dirty && !db.saveSettings(s.settings),
        inputDirty: s.inputDirty && !db.saveInputPrefs(db.getInputPrefs()),
      };
    case "import":
      db.reloadInputPrefs();
      return { ...optionsModel(db, audio), tab: s.tab };
    case "sample": {
      if (manifest && s.audioSupported) {
        if (a.kind === "se") {
          const url = soundUrl(manifest, "root", 8159);
          if (url) audio.playSe(url, undefined, false, 1, 0);
        } else {
          const url = voiceUrl(manifest.sound.sample);
          if (url) audio.playVoice(url, 0, false, 1);
        }
      }
      return {};
    }
  }
}
