import { expect, test, vi, afterEach } from "vite-plus/test";
import { sceneLoader, SceneTimeout } from "../../src/engine/app/sceneLoader";
import { loadScene } from "../helpers/headlessHarness";

afterEach(() => {
  vi.useRealTimers();
});
function setup() {
  vi.useFakeTimers();
  const slow = vi.fn(),
    finish = vi.fn();
  const read = vi.fn<(id: string, signal: AbortSignal) => Promise<ReturnType<typeof loadScene>>>(
    () => new Promise<ReturnType<typeof loadScene>>(() => {}),
  );
  const loader = sceneLoader(
    {
      controller: () => new AbortController(),
      delay(ms, run) {
        const id = setTimeout(run, ms);
        return () => clearTimeout(id);
      },
    },
    read,
    () => ({ slow, finish }),
  );
  return { loader, read, slow, finish };
}
test("overlapping reads retire old tickets even if the reader ignores cancellation", async () => {
  const { loader, read, slow, finish } = setup();
  const old = loader.load("1001");
  vi.advanceTimersByTime(2499);
  const next = loader.load("1001");
  expect(read.mock.calls[0][1].aborted).toBe(true);
  await expect(old).rejects.toThrow("superseded");
  expect(loader.pending).toBe(true);
  vi.advanceTimersByTime(2499);
  expect(slow).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(slow).toHaveBeenCalledOnce();
  loader.cancel();
  await expect(next).rejects.toThrow();
  expect(finish).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});
test("deadline aborts stale work and recovery keeps restore bytes alive", async () => {
  const { loader, read, finish } = setup();
  const pending = loader.load("1001");
  vi.advanceTimersByTime(15000);
  await expect(pending).rejects.toBeInstanceOf(SceneTimeout);
  expect(read.mock.calls[0][1].aborted).toBe(true);
  read.mockRejectedValueOnce(new Error("offline"));
  await expect(loader.load("1001")).rejects.toThrow("offline");
  read.mockResolvedValueOnce(loadScene("1001"));
  expect((await loader.load("1001")).id).toBe("1001");
  expect(finish).toHaveBeenCalledTimes(3);
  expect(loader.pending).toBe(false);
  expect(read.mock.calls[2][1].aborted).toBe(false);
  loader.cancel();
  expect(read.mock.calls[2][1].aborted).toBe(true);
});
