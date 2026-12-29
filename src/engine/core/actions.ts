import type { SaveBlob } from "./save.ts";

export type HoldSource = "ctrl" | number;
export type Panel = "menu" | "save" | "load" | "history";

/** Choice values are one-based script values, not visible row indices. */
export type GameAction =
  | { type:"advance" }
  | { type:"previousPage" }
  | { type:"replayVoice" }
  | { type:"choose"; value:number }
  | { type:"highlight"; index:number; focus?:boolean }
  | { type:"toggleAuto" }
  | { type:"toggleSkip" }
  | { type:"startHeldSkip"; source:HoldSource }
  | { type:"stopHeldSkip"; source?:HoldSource }
  | { type:"toggleHide" }
  | { type:"openPanel"; panel:Panel }
  | { type:"closePanel" }
  | { type:"rewind"; index:number }
  | { type:"quickSave" }
  | { type:"quickLoad" }
  | { type:"save"; slot:number }
  | { type:"restoreSave"; blob:SaveBlob }
  | { type:"movieEnded" }
  | { type:"readOffset"; offset:number }
  | { type:"reducedMotion"; enabled:boolean };
