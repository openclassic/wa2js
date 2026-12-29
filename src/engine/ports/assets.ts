import type { Manifest } from "../core/media.ts";
import type { Scenario } from "../core/flow.ts";

export interface ManifestPort {
  loadManifest(): Promise<Manifest>;
}
export interface Cancellation {
  throwIfAborted(): void;
  addEventListener(type: "abort", fn: () => void, options?: { once: boolean }): void;
  removeEventListener(type: "abort", fn: () => void): void;
}
export interface ScenarioPort<S extends Cancellation = Cancellation> {
  readText(manifest: Manifest, key: string, signal: S, priority: "low" | "auto"): Promise<string>;
  prefetch(timeoutMs: number): { signal: S; abort(): void; finish(): void };
}
export interface ValidationPort {
  readProgram(path: string): Promise<Scenario>;
  readScript(path: string): Promise<string>;
  cancel(): void;
}
export type OpenValidation = () => ValidationPort;
