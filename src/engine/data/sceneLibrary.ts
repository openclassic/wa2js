import type { ScenarioPort, Cancellation } from "../ports/assets.ts";
import type { Manifest, ScriptLocale } from "../core/media.ts";
import type { SceneData } from "../ports/runtime.ts";
import type { Scenario } from "../core/flow";
/** Select a token bank independently of the shared program and its save cursor. */
export function sceneTextPath(m: Pick<Manifest, "lang" | "locales">, id: string, locale = m.lang) {
  const bank = locale && m.locales?.[locale];
  if (locale && locale !== m.lang && !bank) throw new Error("Unavailable script locale " + locale);
  return (bank ?? "scripts/root") + "/" + id + ".txt";
}

export async function readSceneText<S extends Cancellation>(
  assets: ScenarioPort<S>,
  m: Manifest,
  id: string,
  signal: S,
  locale?: ScriptLocale,
  priority: "low" | "auto" = "auto",
) {
  return assets.readText(m, sceneTextPath(m, id, locale), signal, priority);
}

async function loadSceneData<S extends Cancellation>(
  assets: ScenarioPort<S>,
  m: Manifest,
  id: string,
  signal: S,
  priority: "low" | "auto",
) {
  const other = m.lang === "ja" ? "zh" : "ja";
  const [txt, program, alternate] = await Promise.all([
    readSceneText(assets, m, id, signal, m.lang, priority),
    assets.readText(m, "scenario/" + id + ".json", signal, priority).then<Scenario>(JSON.parse),
    m.lang && m.locales?.[other] ? readSceneText(assets, m, id, signal, other, priority) : undefined,
  ]);
  signal.throwIfAborted();
  if (
    !Array.isArray(program?.ops) ||
    !program.ops.length ||
    !Number.isInteger(program.entry?.[0]) ||
    program.entry[0] < 0 ||
    program.entry[0] >= program.ops.length
  )
    throw new Error("Invalid program " + id);
  const tokens = txt.split(",");
  for (const op of program.ops) {
    if (
      ("token" in op && tokens[op.token] === undefined) ||
      (op.t === "choice" && (!op.options.length || op.options.some((o) => tokens[o.token] === undefined))) ||
      (op.t === "branch" && (!Number.isInteger(op.to) || op.to < 0 || op.to > program.ops.length))
    )
      throw new Error("Invalid script reference " + id);
  }
  if (alternate !== undefined && m.lang) {
    if (alternate.split(",").length !== tokens.length) throw Error("Unaligned locale " + id);
    return { id, txt, program, banks: { [m.lang]: txt, [other]: alternate } };
  }
  return { id, txt, program };
}

type Hint<S extends Cancellation> = {
  id: string;
  controller: ReturnType<ScenarioPort<S>["prefetch"]>;
  result: Promise<SceneData | undefined>;
  ready: boolean;
};

/** Scoped to one game session and one manifest. Retain only verified script
 * data, never a Runner, route, history, images or decoded audio. */
export class SceneLibrary<S extends Cancellation> {
  private readonly assets: ScenarioPort<S>;
  private readonly manifest: Manifest;
  private readonly recent = new Map<string, SceneData>();
  private hint?: Hint<S>;

  constructor(manifest: Manifest, assets: ScenarioPort<S>) {
    this.assets = assets;
    this.manifest = manifest;
  }

  cancelPending() {
    if (this.hint && !this.hint.ready) {
      this.hint.controller.abort();
      this.hint = undefined;
    }
  }

  prepare(id: string, onReady?: (program: Scenario) => void) {
    if (this.recent.has(id) || this.hint?.id === id) return;
    const sri = this.manifest.integrity;
    if (!sri?.["scenario/" + id + ".json"] || !sri["scripts/root/" + id + ".txt"]) return;
    this.cancelPending();
    const controller = this.assets.prefetch(6500);
    const result = loadSceneData(this.assets, this.manifest, id, controller.signal, "low")
      .then((data) => {
        if (this.hint?.controller === controller) this.hint.ready = true;
        return data;
      })
      .catch(() => {
        // Cancel the sibling fetch too. A later foreground read can retry.
        controller.abort();
        if (this.hint?.controller === controller) this.hint = undefined;
        return undefined;
      })
      .finally(() => controller.finish());
    this.hint = { id, controller, result, ready: false };
    if (onReady)
      void result.then((data) => {
        if (data && this.hint?.controller === controller) onReady(data.program);
      });
  }

  async load(id: string, signal: S): Promise<SceneData> {
    signal.throwIfAborted();
    const cached = this.recent.get(id);
    const hint = this.hint;
    this.hint = undefined;
    if (hint?.id === id) {
      // Hand off cancellation to the navigation. A menu/visibility change
      // may cancel speculation, but must not interrupt the actual read.
      const abort = () => hint.controller.abort();
      signal.addEventListener("abort", abort, { once: true });
      try {
        const data = await hint.result;
        signal.throwIfAborted();
        if (data) return data;
      } finally {
        signal.removeEventListener("abort", abort);
      }
    } else hint?.controller.abort();
    return cached ?? loadSceneData(this.assets, this.manifest, id, signal, "auto");
  }

  // Commit only after the view accepted the request ticket and restored the
  // cursor. An abandoned navigation cannot evict a working rewind point.
  commit(data: SceneData) {
    const { id } = data;
    this.recent.delete(id);
    this.recent.set(id, data);
    if (this.recent.size > 2) this.recent.delete(this.recent.keys().next().value!);
  }
}
