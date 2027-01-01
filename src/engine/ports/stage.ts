import type { ExposureRGB } from "../core/exposure.ts";
import type { Chroma } from "../core/types.ts";
import type { EncodedImage } from "./storage.ts";

export interface BitmapSize {
  width: number;
  height: number;
}
export interface Texture extends BitmapSize {
  id: string;
  generation: number;
}
export type Lookup = (id: string) => Texture | null | undefined; // pending / unavailable
export interface StageAssets {
  image: Lookup;
  interimPlate?: Lookup;
  restorePreview?: Lookup;
  chapterPreview?: Lookup;
}
export type XY = [number, number];
export type Rect = [number, number, number, number];
export type Paint =
  | {
      op: "image";
      tex: Texture;
      dst: XY | Rect;
      src?: Rect;
      alpha: number;
      tone?: { curve?: string; chroma: Chroma; actorLight?: string };
    }
  | {
      op: "overlay";
      tex: Texture;
      rect: Rect | [...Rect, ...Rect];
      blend: number;
      alpha: number;
      scale: number;
      pivot: XY;
    }
  | { op: "particles"; tex: Texture; cells: Float64Array; start: number; count: number }
  | { op: "exposure"; rgb: ExposureRGB }
  | { op: "fill"; color: string; dst: Rect; alpha: number }
  | { op: "label"; text: string; at: XY; alpha: number }
  | { op: "masked"; tex: Texture; mask: Texture; code: number; amount: number; delta: number };
export type Wipe =
  | { kind: "mask"; mask: Texture; reverse: boolean; shader?: number }
  | { kind: "zoom" }
  | { kind: "slide"; frames: number; steps: readonly { alphaByte: number; boundary: number }[] };
export type Mix = {
  amount: number;
  alphaByte: number;
  wipe?: Wipe;
  scale?: number;
  targetTick?: number;
  delta?: number;
};
export type Pass =
  | { op: "swap" | "clear" }
  | { op: "freeze"; mix: Mix }
  | { op: "plate"; target: "front" | "back"; items: Paint[] }
  | { op: "composite"; mix: Mix; offset: XY; items: Paint[] }
  | { op: "preview"; tex: Texture; light: ExposureRGB }
  | { op: "restoreHeld"; light: ExposureRGB }
  | { op: "card"; items: Paint[] };
export interface RenderFrame {
  runnerId: number;
  frameId: number;
  passes: Pass[];
  backgroundIds: string[];
  messageOffset: XY;
  waiting: string[];
  artworkCandidate?: string;
  frameReady: boolean;
  loadingPlate: boolean;
  loadingLayers: boolean;
  hasLayers: boolean;
  needsRedraw: boolean;
  fading: boolean;
}
export interface Presented {
  frameId: number;
  accepted: boolean;
}
// Ordered incremental frames. Consume synchronously and retain inputs needed for recovery.
export interface StagePort {
  present(frame: RenderFrame): Presented;
  capture(frameId: number): Promise<EncodedImage | undefined>;
  dispose(): void;
}
