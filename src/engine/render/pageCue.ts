import { frameAt, type Animation } from "../core/overlays.ts";

// 40a37f loads page_02 into F1 and page_01 into F2. 410d64..410ef2
// positions exactly one at the text pen and ramps its opacity over 30 ticks.
// 43ab40 returns text object +0x18. The parser clears it at 4465e8,
// exits early at an inline click stop (4468a7), and sets it at 447795
// after reaching the terminator at full opacity. Mode only moves the pen.
export function pageCue(animations: Record<string, Animation> | undefined, complete: boolean, tick: number) {
  const name = complete ? "page_02" : "page_01";
  const anim = animations?.[name];
  if (!anim?.ticks || !anim.fps || !anim.frames.length) return;
  const frame = Math.max(0, Math.floor(tick));
  const [x, y, width, height, dx, dy] = frameAt(anim, (frame * 1000) / 60);
  return { name, x, y, width, height, dx, dy, alpha: Math.min(255, Math.floor((frame * 255) / 30)) };
}
