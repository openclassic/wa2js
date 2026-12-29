import type { GameAction } from "../core/actions.ts";
import type { InputPrefs, SwipeDirection } from "../core/inputPrefs.ts";

export function swipeDirection(dx: number, dy: number): SwipeDirection | null {
  const x = Math.abs(dx),
    y = Math.abs(dy);
  if (Math.max(x, y) < 56) return null;
  if (y >= x * 1.5) return dy < 0 ? "up" : "down";
  if (x >= y * 1.5) return dx < 0 ? "left" : "right";
  return null;
}

export function swipeAction(
  prefs: InputPrefs,
  dx: number,
  dy: number,
  interrupted: boolean,
): GameAction | undefined {
  const dir = swipeDirection(dx, dy);
  if (!prefs.enabled || !dir) return;
  switch (prefs.swipe[dir]) {
    case "log":
      return { type: "openPanel", panel: "history" };
    case "hide":
      return { type: "toggleHide" };
    case "menu":
      return { type: "openPanel", panel: "menu" };
    case "advance":
      return interrupted ? undefined : { type: "advance" };
  }
}

export function dragged(dx: number, dy: number) {
  return Math.hypot(dx, dy) > 10;
}

export function longPress(elapsed: number) {
  return elapsed >= 600;
}

export function repeatedTap(dx: number, dy: number, elapsed: number) {
  return elapsed < 260 && Math.hypot(dx, dy) < 32;
}
