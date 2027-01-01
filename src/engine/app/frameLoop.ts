import type { GameSession, SceneWait } from "../core/session.ts";
import type { Runner } from "../core/runner.ts";
import type { Manifest } from "../data/manifest.ts";
import { assetScope } from "../data/manifest.ts";
import type { StagePort, StageAssets, Paint, RenderFrame } from "../ports/stage.ts";
import type { AudioPolicy } from "../media/audioPolicy.ts";
import { projectScene } from "../render/scene.ts";
import { RenderState } from "../render/stageState.ts";
import { frameFlags } from "./routing.ts";

export interface Card {
  stamp?: string;
  advance(ms: number, cardTick?: number): unknown;
  paints(): Paint[];
  dispose(): void;
}
export interface PlayStage extends StagePort {
  assets: StageAssets;
  recover?: boolean;
  draw?(paint: () => void): void;
  card?(step: SceneWait["step"], scope: string): Card | undefined;
  retain?(ids: Set<string>): void;
  preview?(scene: string, name: string): StageAssets["restorePreview"];
  output?(reveal: number, windowDelta: number): void;
  presented?(plan: RenderFrame, scope: string): void;
}
export function frameLoop(
  stage: PlayStage,
  manifest: Manifest,
  policy: AudioPolicy,
  artwork: (scope: string, id: string) => void,
  seeds?: [number, number],
) {
  const state = new RenderState(...(seeds ?? []));
  let last = 0,
    runnerId = 0,
    frameId = 0,
    dirty = true,
    restored = false;
  let card: Card | undefined, preview: StageAssets["restorePreview"];
  function clearCard() {
    card?.dispose();
    card = undefined;
  }
  function reset(now: number) {
    last = now;
    dirty = true;
  }
  function tick(game: GameSession, now: number, hidden: boolean, obscured: boolean, pending: boolean) {
    const dt = Math.max(0, now - last);
    last = now;
    const { paused, readingBlocked } = frameFlags(game, hidden, obscured);
    const pendingArt = state.loadingLayers || state.loadingPlate;
    if (!hidden) {
      const before = game.stageTime;
      game.tick(dt, {
        paused,
        readingBlocked,
        ...policy.holds(),
        platePending: state.loadingPlate && !state.frameReady,
        animateLayers: state.hasLayers && !dirty,
      });
      stage.output?.(game.line ? Math.floor(game.reveal) : -1, paused ? 0 : game.stageTime - before);
    }
    const r = game.runner;
    if (!r || pending || (paused && !pendingArt && !dirty)) return;
    if (!dirty && !game.wait && !state.needsRedraw && !stage.recover && !card) return;
    const paint = () => {
      dirty = false;
      const scope = assetScope(manifest, r.scene);
      const scene = projectScene(
        r,
        runnerId,
        scope,
        !game.reduced && !game.skip,
        game.stageTime,
        hidden,
        !!preview,
      );
      const { plan, cameraMs } = state.advance(
        scene,
        manifest,
        { ...stage.assets, restorePreview: preview },
        restored || stage.recover,
      );
      restored = false;
      if (card) plan.passes.push({ op: "card", items: card.paints() });
      r.cameraMs = cameraMs;
      const receipt = stage.present(plan);
      const image = state.accept(plan, receipt);
      if (image) artwork(scope, image);
      if (receipt.accepted && receipt.frameId === plan.frameId) {
        frameId = plan.frameId;
        if (state.frameReady) preview = undefined;
        stage.presented?.(plan, scope);
      } else {
        restored = dirty = true;
        frameId = 0;
      }
    };
    if (stage.draw) stage.draw(paint);
    else paint();
  }
  return {
    state,
    tick,
    reset,
    rebase(now: number) {
      last = now;
    },
    get active() {
      return !!(dirty || card || stage.recover || state.needsRedraw || state.loadingLayers);
    },
    get card() {
      return card;
    },
    get painted() {
      return !!frameId && !dirty && !state.loadingPlate && !state.loadingLayers;
    },
    capture: async () =>
      frameId && state.frameReady && !state.loadingLayers && !state.loadingPlate
        ? stage.capture(frameId)
        : undefined,
    invalidate() {
      dirty = true;
    },
    restore(now: number) {
      restored = true;
      reset(now);
    },
    enter(r: Runner, restore: boolean) {
      clearCard();
      runnerId++;
      frameId = 0;
      preview = restore ? stage.preview?.(r.scene, r.bg ?? r.bgStems?.[0] ?? "") : undefined;
    },
    wait(r: Runner, step: SceneWait["step"]) {
      card = stage.card?.(step, assetScope(manifest, r.scene));
    },
    clearCard,
    finish(r: Runner) {
      state.finishTransition(projectScene(r, runnerId, "", true, 0));
    },
    dispose() {
      clearCard();
      stage.dispose();
    },
  };
}
