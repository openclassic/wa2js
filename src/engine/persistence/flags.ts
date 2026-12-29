import type { StoragePort } from "../ports/storage.ts";
import { validFlags } from "./saveSchema.ts";
import { FLAGS, PROFILE_REVISION } from "./keys.ts";
export function createFlags({ durable, changed: notifyStorageChange }: StoragePort) {
  let revision: string | null | undefined;
  let session = 0;
  let replacing = false;
  let flagsRaw: string | null | undefined;
  let persisted: number[] = [],
    pending: number[] = [];
  const earned = new Set<number>();

  function syncFlags() {
    try {
      const next = durable.get(PROFILE_REVISION);
      // An existing tab may receive a storage event halfway through a large
      // restore. Wait for its commit or rollback before reconciling flags.
      // A newly opened document can recover even after an interrupted import.
      replacing = revision !== undefined && revision !== next && !!next?.startsWith("~");
      if (replacing) return false;
      const raw = durable.get(FLAGS);
      if (next === revision && raw === flagsRaw) return true;
      const flags: unknown = JSON.parse(raw ?? "[]");
      if (!validFlags(flags)) return false;
      // Two tabs can both see the same durable snapshot, then publish
      // different additions. Repair only our own displaced unlocks. An import,
      // deletion or pure rollback always wins over this reader's old state.
      const lost = persisted.filter((f) => !flags.includes(f));
      const conflict =
        lost.length && lost.every((f) => earned.has(f)) && flags.some((f) => !persisted.includes(f));
      if ((revision !== undefined && revision !== next) || (lost.length && !conflict)) {
        session++;
        pending = [];
        earned.clear();
      } else if (conflict) pending = [...new Set([...pending, ...lost])];
      revision = next;
      flagsRaw = raw;
      persisted = flags;
      return true;
    } catch {
      return false;
    }
  }

  function progressSession() {
    syncFlags();
    return replacing ? -1 : session;
  }

  function gameFlags() {
    syncFlags();
    return [...new Set([...persisted, ...pending])];
  }

  function flushFlags(owner: number) {
    if (!pending.length || !syncFlags() || owner !== session) return;
    const merged = [...new Set([...persisted, ...pending])];
    if (!validFlags(merged)) return;
    const raw = JSON.stringify(merged);
    try {
      durable.set(FLAGS, raw);
      for (const f of pending) earned.add(f);
      flagsRaw = raw;
      persisted = merged;
      pending = [];
      notifyStorageChange("progress", FLAGS);
    } catch {
      /* Keep the unlock in memory and retry on the next stop. */
    }
  }

  function unlock(flags: number[], owner = session) {
    const writable = syncFlags();
    if (owner !== session) return;
    if (!pending.length && flags.every((f) => persisted.includes(f))) return;
    pending = [...new Set([...pending, ...flags])].filter((f) => !persisted.includes(f));
    if (!writable || !pending.length) return;
    flushFlags(owner);
  }

  return { progressSession, gameFlags, unlock };
}
