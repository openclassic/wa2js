import type { Manifest } from "../core/media.ts";
import type { Scenario } from "../core/flow.ts";

export class MissingManifest extends Error {}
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
  locales?: Manifest["locales"];
  readProgram(path: string): Promise<Scenario>;
  readScript(path: string): Promise<string>;
  cancel(): void;
}
export type OpenValidation = () => ValidationPort;

export type CancelSource<S> = { signal: S; abort(): void };
export interface Scheduler<S> {
  controller(): CancelSource<S>;
  delay(ms: number, run: () => void): () => void;
}
export type HintSignal = Cancellation & { readonly aborted: boolean };
export interface PreloadPort<S extends HintSignal> extends Scheduler<S> {
  now(): number;
  frame(run: () => void): () => void;
  sample(): { ms: number; bytes: number } | undefined;
  permitsPreload(movie?: boolean): boolean;
  permitsConstrainedPreload(): boolean;
  watchPreload(cancel: () => void, cancelMovie?: () => void): () => void;
  preloadImage(url: string, signal: S, priority: "chapter" | "speculative" | "entry"): boolean;
  preloadPreview(url: string, signal: S): void;
  preparedImages(urls: string[], signal: S): Promise<boolean>;
  cachedImage(url: string): boolean;
  prepareSavedFrame(frame: Set<string>, signal: S): void;
  prepareSavedPreview(frame: Set<string>, signal: S): void;
  audio: import("./audio.ts").AudioWarm<S> & {
    readonly effectStarting: boolean;
    effectLoading(channel: number): boolean;
    voiceBusy(): boolean;
    voiceWindow(url: string): { elapsed: number; remaining: number } | undefined;
  };
}
