import type { Runner } from "../core/runner.ts";
import type { ExposureRGB } from "../core/exposure.ts";
export type { RenderFrame } from "../ports/stage.ts";

type Visual = Pick<
  Runner,
  | "scene"
  | "bg"
  | "bgStems"
  | "filter"
  | "chroma"
  | "tod"
  | "sprites"
  | "positions"
  | "spriteStyle"
  | "bgFadeMs"
  | "transition"
  | "camera"
  | "cameraMs"
  | "layers"
  | "layerMs"
  | "weather"
  | "shake"
>;
export type RenderScene = Readonly<
  Visual & {
    runnerId: number;
    scope: string;
    stageMs: number;
    animated: boolean;
    hidden: boolean;
    firstRestore: boolean;
    light: ExposureRGB;
  }
>;

// Borrow script objects for identity comparisons only. No runner methods cross the port.
export function projectScene(
  r: Runner,
  runnerId: number,
  scope: string,
  animated: boolean,
  stageMs: number,
  hidden = false,
  firstRestore = false,
): RenderScene {
  const {
    scene,
    bg,
    bgStems,
    filter,
    chroma,
    tod,
    sprites,
    positions,
    spriteStyle,
    bgFadeMs,
    transition,
    camera,
    cameraMs,
    layers,
    layerMs,
    weather,
    shake,
  } = r;
  return {
    runnerId,
    scope,
    animated,
    stageMs,
    hidden,
    firstRestore,
    light: r.light(animated),
    scene,
    bg,
    bgStems,
    filter,
    chroma,
    tod,
    sprites,
    positions,
    spriteStyle,
    bgFadeMs,
    transition,
    camera,
    cameraMs,
    layers,
    layerMs,
    weather,
    shake,
  };
}
