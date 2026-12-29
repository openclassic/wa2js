import type { StoragePort } from "../ports/storage.ts";
/** Per-scene bitsets, addressed by the source token rather than the transient PC. */
import type { Runner } from "../core/runner.ts";
import { finishPassage } from "../core/text.ts";
import { encodeBase64, decodeBase64 } from "../data/base64.ts";
export { passage } from "../core/text.ts";

// Old readers knew only whole tokens. The extras use tokens 0..122.
// Reserve bits from 256 for their own paragraph-level read receipts.
function receipt(runner: Runner, token: number) {
  return runner.paragraphs > 1 ? 256 + 16 * token + runner.paragraph : token;
}

type Page = { bits: Uint8Array; raw?: string | null; dirty: boolean };
export function createReading(
  { durable, changed: notifyStorageChange }: StoragePort,
  progressSession: () => number,
) {
  const pages = new Map<string, Page>();
  let binding: { reader: number } | undefined;
  let session: number | undefined;

  function bindReading(reader: number) {
    const owner = { reader };
    binding = owner;
    return () => {
      if (binding === owner) binding = undefined;
    };
  }

  function page(key: string) {
    const current = progressSession();
    if (current < 0) return;
    if (current !== session) {
      session = current;
      pages.clear();
    }
    if (binding && binding.reader !== current) return;
    let p = pages.get(key);
    if (!p) {
      p = { bits: new Uint8Array(), dirty: false };
      pages.set(key, p);
    }
    try {
      const raw = durable.get(key);
      if (raw === p.raw) return p;
      if (raw === null && p.raw !== undefined) {
        p.bits = new Uint8Array();
        p.dirty = false;
      } else {
        // Choices in different tabs can reveal disjoint parts of one
        // scene. Read receipts only grow within a profile revision.
        const binary = decodeBase64(raw ?? "");
        const bits = new Uint8Array(Math.max(binary.length, p.bits.length));
        p.dirty = false;
        for (let i = 0; i < bits.length; i++) {
          const saved = binary[i] || 0;
          bits[i] = saved | p.bits[i];
          if (bits[i] !== saved) p.dirty = true;
        }
        p.bits = bits;
      }
      p.raw = raw;
    } catch {
      p.raw = undefined;
    } // Restricted storage still permits in-memory skip.
    return p;
  }

  function flush(key: string, p: Page | undefined) {
    if (!p?.dirty || p.raw === undefined) return;
    try {
      const raw = encodeBase64(p.bits);
      durable.set(key, raw);
      p.raw = raw;
      p.dirty = false;
      notifyStorageChange("progress", key);
    } catch {
      /* Retry on the next stop, including a repeat of this line. */
    }
  }

  function repairReading(key: string | null) {
    if (key && pages.has(key)) flush(key, page(key));
  }
  function flushReading() {
    for (const [key, p] of pages) if (p.dirty) flush(key, page(key));
  }
  function hasRead(runner: Runner) {
    const op = runner.events[runner.idx];
    if (op?.t !== "line") return false;
    const p = page("wa2.read." + runner.scene);
    if (!p) return false;
    const read = (bit: number) => !!(p.bits[bit >>> 3] & (1 << (bit % 8)));
    return read(op.token) || read(receipt(runner, op.token));
  }

  function markRead(runner: Runner) {
    const op = runner.events[runner.idx];
    if (op?.t !== "line") return;
    const key = "wa2.read." + runner.scene,
      p = page(key);
    if (p) {
      const bit = receipt(runner, op.token);
      const i = bit >>> 3,
        mask = 1 << (bit % 8);
      if (!(p.bits[i] & mask)) {
        if (p.bits.length <= i) {
          const expanded = new Uint8Array(i + 32);
          expanded.set(p.bits);
          p.bits = expanded;
        }
        p.bits[i] |= mask;
        p.dirty = true;
      }
      flush(key, p);
    }
  }

  function finishReading(runner: Runner, timed = false) {
    markRead(runner);
    finishPassage(runner, timed);
  }

  function visitedScene(scene: string) {
    return !!page("wa2.read." + scene)?.bits.some((byte) => byte !== 0);
  }

  return { bindReading, repairReading, flushReading, hasRead, markRead, finishReading, visitedScene };
}
