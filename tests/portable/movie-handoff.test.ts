import { expect, test, vi } from "vite-plus/test";
import { storyFilms, videoPolicy, quietTime } from "../../src/engine/media/videoPolicy";
import { permits, constrainedPreload } from "../../src/engine/media/networkPolicy";
import { movieUrl } from "../../src/engine/core/media";
import { manifest } from "../helpers/headlessHarness";

test("opening reservation adopts the first segment exactly once and rejects stale receipts", () => {
  const url = movieUrl(manifest, 10)!;
  expect(url).toBe(manifest.movies.ic010);
  const select = storyFilms(),
    finish = vi.fn(),
    buffer = vi.fn(),
    policy = videoPolicy(finish, buffer);
  const hint = select(null, 0, url)!;
  policy.set(hint);
  expect(policy.receive({ ...hint, type: "ended" })).toBe(false);
  policy.finish();
  expect(finish).not.toHaveBeenCalled();
  const playlist = [url, url];
  const first = select(playlist, 0, null)!;
  expect(first.key).toBe(hint.key);
  expect(select(playlist, 0, null)).toEqual(first);
  policy.set(first);
  expect(policy.receive({ ...first, owner: "gallery", type: "ended" })).toBe(false);
  policy.receive({ ...first, type: "ended" });
  policy.finish();
  expect(finish).toHaveBeenCalledOnce();
  const second = select(playlist, 1, null)!;
  expect(second.key).not.toBe(first.key);
  policy.set(second);
  expect(policy.receive({ ...first, type: "ended" })).toBe(false);
  policy.finish();
  policy.receive({ ...second, type: "ended" });
  expect(finish).toHaveBeenCalledTimes(2);
  expect(select([...playlist], 1, null)?.key).not.toBe(second.key);
  expect(select(null, 0, null)).toBeNull();
});
test("quiet time needs two seconds, continuous tail coverage and playback", () => {
  const p = {
    seconds: 2,
    duration: 20,
    rate: 2,
    paused: false,
    seeking: false,
    lastRange: [2, 19.95] as const,
  };
  expect(quietTime(p)).toEqual({ ready: true, remainingMs: 9000 });
  expect(quietTime({ ...p, paused: true })).toBeUndefined();
  expect(quietTime({ ...p, seeking: true })).toBeUndefined();
  expect(quietTime({ ...p, seconds: 1.99 })?.ready).toBe(false);
  expect(quietTime({ ...p, lastRange: [3, 20] })?.ready).toBe(false);
  expect(quietTime({ ...p, lastRange: [0, 19.94] })?.ready).toBe(false);
});
test("3G only permits confirmed handoffs, cellular suppresses film speculation", () => {
  const n = { online: true, visible: true, saveData: false, cellular: true, effectiveType: "3g" };
  expect([permits(n), constrainedPreload(n)]).toEqual([false, true]);
  for (const change of [{ saveData: true }, { online: false }, { visible: false }, { effectiveType: "2g" }]) {
    const link = { ...n, ...change };
    expect(permits(link) || constrainedPreload(link)).toBe(false);
  }
  n.effectiveType = "4g";
  expect(permits(n)).toBe(true);
  expect(permits(n, true)).toBe(false);
});
