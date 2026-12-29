import type { StoragePort } from "../ports/storage.ts";
import type { Manifest } from "../core/media.ts";
import type { Route } from "../core/flow.ts";
import { nonce as makeNonce } from "../ports/storage.ts";
import { sameDecision, type Decision } from "./journey.ts";
import type { SaveBlob } from "../core/save.ts";
export type PendingChoice = NonNullable<Route["trail"]>;
const key = "wa2.pending-choice.v1";
const limit = 12 * 1024;

// The URL is shareable. Only the original history entry holds this nonce,
// and only its tab has both the receipt and the ordinary pre-choice stop.
export function createPendingChoice(host: StoragePort, journey: () => { nodes: Decision[] }) {
  const { tab } = host;
  function clearPendingChoice() {
    try {
      tab.remove(key);
    } catch {
      /* private browsing */
    }
    try {
      host.setChoiceNonce?.(null);
    } catch {
      /* no matching receipt remains */
    }
  }

  function identity(m: Manifest, save: SaveBlob) {
    const digest = m.integrity?.["scenario/" + save.scene + ".json"];
    const script = m.integrity?.["scripts/root/" + save.scene + ".txt"];
    if (!digest || !script || !save.route || save.cursor?.kind !== "choice") return;
    return JSON.stringify([save.scene, save.idx, save.cursor.token, save.at, digest, script, save.route]);
  }

  function rememberChoice(m: Manifest, save: SaveBlob | null, pick?: PendingChoice) {
    if (!save || !pick) return false;
    const stop = identity(m, save);
    if (!stop) return false;
    try {
      if (!host.setChoiceNonce) return false;
      const nonce = makeNonce(host);
      // pagehide already persists the full stop. Never duplicate the log on
      // the input path, even when a long novel has filled the history.
      const receipt = JSON.stringify({ nonce, stop, pick });
      if (receipt.length > limit) return false;
      tab.set(key, receipt);
      host.setChoiceNonce(nonce);
      return true;
    } catch {
      // Leave the ordinary decision save intact on quota/privacy failures.
      clearPendingChoice();
      return false;
    }
  }

  function pendingChoice(m: Manifest, save: SaveBlob | null): PendingChoice | undefined {
    const navigation = host.navigation?.();
    if (!save || navigation !== "reload") return;
    try {
      const nonce = host.choiceNonce?.();
      if (typeof nonce !== "string" || !nonce) return;
      const raw = tab.get(key);
      if (!raw || raw.length > limit) return;
      const receipt = JSON.parse(raw);
      if (receipt?.nonce !== nonce || !receipt.stop || receipt.stop !== identity(m, save)) return;
      const pick = receipt.pick;
      // The route log must still contain this actual selection. Clearing or
      // replacing the user's progress must not resurrect an obsolete branch.
      const node = journey().nodes.find((n) => n.id === pick?.id);
      if (!node || !sameDecision(node.save, save) || !node.picked.some((p) => p.value === pick.value)) return;
      return { id: node.id, value: pick.value };
    } catch {
      return;
    }
  }

  return { clearPendingChoice, rememberChoice, pendingChoice };
}
