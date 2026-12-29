import type { SwipeDirection } from "../core/inputPrefs.ts";
import type { GameSession } from "../core/session.ts";

export interface PadSample {
  connected: boolean;
  mapping: string;
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

export const buttons = [
  "confirm",
  "cancel",
  "log",
  "hide",
  "auto",
  "skip",
  "pageUp",
  "pageDown",
  "help",
  "menu",
  undefined,
  undefined,
  "up",
  "down",
  "left",
  "right",
] as const;
export type Command = NonNullable<(typeof buttons)[number]>;
export type Direction = SwipeDirection;

export type Reader = Pick<
  GameSession,
  "heldSkip" | "loading" | "movie" | "panel" | "hidden" | "auto" | "skip" | "choices" | "selected" | "line"
>;
