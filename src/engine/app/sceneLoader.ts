import type { HintSignal, Scheduler } from "../ports/assets.ts";
import type { SceneData } from "../ports/runtime.ts";

export class SceneTimeout extends Error {}

// The successful request owns its speculative restore bytes until adoption
// or the next navigation. Only the foreground read owns the slow indicator.
export function sceneLoader<S extends HintSignal>(
  scheduler: Scheduler<S>,
  read: (id: string, signal: S) => Promise<SceneData>,
  status: (id: string) => { slow(): void; finish(): void },
) {
  let generation = 0;
  let owner: (() => void) | undefined;
  let pending = false;
  function cancel() {
    generation++;
    owner?.();
    owner = undefined;
    pending = false;
  }
  async function load(id: string, prepare?: (signal: S) => void) {
    cancel();
    const ticket = generation;
    const request = scheduler.controller();
    pending = true;
    const indicator = status(id);
    let reject!: (err: Error) => void;
    const slow = scheduler.delay(2500, () => {
      if (ticket === generation && pending) indicator.slow();
    });
    const timeout = scheduler.delay(15000, () => {
      if (ticket !== generation || !pending) return;
      reject(new SceneTimeout(id));
      request.abort();
    });
    owner = () => {
      reject(new Error("Scene superseded"));
      request.abort();
    };
    try {
      const result = await new Promise<SceneData>((resolve, fail) => {
        reject = fail;
        read(id, request.signal).then(resolve, fail);
        prepare?.(request.signal);
      });
      if (ticket !== generation) throw new Error("Scene superseded");
      request.signal.throwIfAborted();
      return result;
    } catch (error) {
      request.abort();
      throw error;
    } finally {
      slow();
      timeout();
      indicator.finish();
      if (ticket === generation) {
        pending = false;
        owner = () => request.abort();
      }
    }
  }
  return {
    load,
    cancel,
    get pending() {
      return pending;
    },
  };
}
