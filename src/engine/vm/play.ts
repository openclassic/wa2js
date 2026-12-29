import type { Choice as ReaderChoice } from "../core/runner.ts";
import type { GameSession, ReaderLine, ReaderRow } from "../core/session.ts";
import type { GameAction } from "../core/actions.ts";
import type { Settings } from "../persistence/settings.ts";
type Typography = Pick<Settings, "textSize" | "fontFamily" | "lineSpacing" | "dialogOpacity">;
export interface ReadingProps {
  held?: { novel: boolean; frames?: number; height: number };
  animated?: boolean;
  line: ReaderLine | null;
  choices: readonly ReaderChoice[];
  rows: readonly ReaderRow[];
  selected: number;
  dispatch: (action: PlayAction) => void;
  interruptible: boolean;
  canReplay: boolean;
  onReadOffset?: (line: ReaderLine, offset: number) => void;
  hidden: boolean;
  blocked: boolean;
  typography: Typography;
}

import type { HistoryLine, SaveBlob } from "../core/save.ts";
import type { Film } from "../ports/video.ts";
export type PlayAction =
  | Exclude<
      GameAction,
      {
        type:
          | "save"
          | "restoreSave"
          | "readOffset"
          | "reducedMotion"
          | "movieEnded"
          | "startHeldSkip"
          | "stopHeldSkip";
      }
    >
  | { type: "readOffset"; lineId: number; offset: number }
  | { type: "retry"; id: string }
  | { type: "dismiss"; message: string }
  | { type: "exit" };
export type SceneRequest = Readonly<{
  id: string;
  retry?: boolean;
  offline?: boolean;
  timedOut?: boolean;
  invalidSave?: boolean;
}>;
export interface PlayStatus {
  request: SceneRequest | null;
  stale: boolean;
  errors: readonly string[];
  toast: string | null;
}
export type HistoryItem = Omit<HistoryLine, "stop"> & { index: number; rewind?: "choice" | "line" };
export type PlayVM = Readonly<
  PlayStatus &
    Pick<
      GameSession,
      | "panel"
      | "selected"
      | "hidden"
      | "auto"
      | "skip"
      | "loading"
      | "liveText"
      | "endCard"
      | "calendar"
      | "held"
      | "reduced"
    > & {
      playId: number;
      scene: string;
      lineId: number;
      line: Readonly<ReaderLine> | null;
      choices: readonly ReaderChoice[];
      rows: readonly ReaderRow[];
      replay: boolean;
      canReplay: boolean;
      blocked: boolean;
      wakeLockWanted: boolean;
      toolbar: Readonly<{ visible: boolean }>;
      movie: Readonly<Film> | null;
      stamp?: string;
      backlog: readonly HistoryItem[] | null;
      currentStop: SaveBlob | null;
      settings: Readonly<Settings>;
    }
>;
