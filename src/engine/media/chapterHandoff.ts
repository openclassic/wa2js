import type { CancelSource, HintSignal, PreloadPort } from "../ports/assets.ts";
import { entryCast, entryPlate, indexedPlate, type Destination } from "./lookahead.ts";
import type { Manifest } from "../data/manifest.ts";
import type { SceneLibrary } from "../data/sceneLibrary.ts";

type Preparation<S> = {
  scene: string;
  url?: string;
  controller: CancelSource<S>;
  compact: boolean;
  full: boolean;
  cast?: string[];
  castDue?: boolean;
};

// A confirmed chapter change has two useful windows on a slow link:
// the outgoing pause can carry the scripts and a small preview, and a
// visible chapter card can carry full artwork. Don't predict either on
// a metered opt-out, at a choice, or while reading on 3G.
export class ChapterHandoff<S extends HintSignal> {
  private readonly io: PreloadPort<S>;
  private current?: Preparation<S>;
  private shot?: CancelSource<S>;
  private readonly manifest: Manifest;
  private readonly library: SceneLibrary<S>;
  constructor(io: PreloadPort<S>, manifest: Manifest, library: SceneLibrary<S>) {
    this.io = io;
    this.manifest = manifest;
    this.library = library;
  }

  get constrained() {
    return !!(this.current?.compact || this.shot) && this.io.permitsConstrainedPreload();
  }
  cancel() {
    this.shot?.abort();
    this.shot = undefined;
    this.current?.controller.abort();
    this.current = undefined;
  }
  enter(scene: string, restoring: boolean) {
    this.shot?.abort();
    this.shot = undefined;
    if (restoring || this.current?.scene !== scene) this.cancel();
  }
  nextShot(urls: string[]) {
    this.shot?.abort();
    this.shot = this.io.controller();
    for (const url of urls) this.io.preloadImage(url, this.shot.signal, "chapter");
  }
  // A long, already decoded final voice can carry the next backdrop
  // before the chapter pause. Leave scripts and sprites at their cues.
  voicedExit(dest: Destination) {
    const url = indexedPlate(this.manifest, dest);
    if (!url || !this.manifest.losslessPlates?.includes(url) || !this.io.permitsConstrainedPreload()) return;
    if (this.current?.scene === dest.scene && this.current.url === url && this.current.full) return;
    this.cancel();
    const controller = this.io.controller();
    if (this.io.preloadImage(url, controller.signal, "chapter"))
      this.current = { scene: dest.scene, url, controller, compact: true, full: true };
  }
  entry(scene: string, url?: string) {
    if (!url || !this.io.permitsPreload()) return;
    const prior = this.current;
    if (prior?.scene === scene && prior.url === url && prior.full) return;
    this.cancel();
    const controller = this.io.controller();
    if (this.io.preloadImage(url, controller.signal, "entry"))
      this.current = { scene, url, controller, compact: false, full: true };
  }

  prepare(dest: Destination, reduced: boolean, phase: "reading" | "pause" | "card") {
    const compact = !this.io.permitsPreload();
    if (compact && (phase === "reading" || reduced || !this.io.permitsConstrainedPreload())) return;
    const first = indexedPlate(this.manifest, dest, reduced);
    let task = this.current;
    if (!task || task.scene !== dest.scene || (first && task.url !== first)) {
      this.cancel();
      task = this.current = {
        scene: dest.scene,
        url: first,
        controller: this.io.controller(),
        compact,
        full: false,
      };
    }
    const active = task;
    const { signal } = active.controller;
    const full = !compact || phase === "card";
    const warm = (url?: string) => {
      if (!url || signal.aborted) return;
      active.url = url;
      // An early tap can reach the pause before the voiced exit's full
      // transfer finishes. A decoded plate suppresses the preview itself.
      if (full) active.full = this.io.preloadImage(url, signal, "chapter");
      else if (this.manifest.savePreviews) this.io.preloadPreview(url, signal);
    };
    warm(active.url);
    this.library.prepare(dest.scene, (program) => {
      if (signal.aborted) return;
      const url = first ?? entryPlate(this.manifest, dest, program, reduced);
      if (!url) return;
      if (!first) warm(url);
      active.cast = entryCast(this.manifest, dest, program, url);
      if (active.castDue) this.cast(dest.scene);
    });
  }

  cast(scene: string) {
    const task = this.current;
    if (!task || task.scene !== scene || (!this.io.permitsPreload() && !this.constrained)) return;
    task.castDue = true;
    for (const url of task.cast ?? []) this.io.preloadImage(url, task.controller.signal, "chapter");
  }
}
