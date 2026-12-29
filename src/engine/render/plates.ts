import type { Lookup } from "../ports/stage.ts";
import { spriteUrl, type Manifest } from "../data/manifest.ts";
import type { RenderScene } from "./scene.ts";
const WIDTH = 1280;

// Position IDs in the script describe a 1/2/3/4-person arrangement. Slot
// identity stays fixed as one character enters or leaves a group.
// Both supplied executables use (1280 - width)/2 + offset[slot] in
// 0x402280..0x4022c7. Signed offsets come from the table at 0x4be0bc.
const centers = [-288, 0, 288, -384, 384, -480, 480, -480, -160, 160, 480].map((x) => 640 + x);

export function characterCenter(slot: number | undefined, index: number, count: number) {
  if (slot !== undefined && centers[slot] !== undefined) return centers[slot];
  // Older saves only recorded the order.
  return (WIDTH * (index + 1)) / (count + 1);
}
// 0x415ce4..0x415d88 loads the Bxxxxxx.amp override when present.
// 0x4be328 otherwise maps opcode 170 to a sprite-only LUT.
const lightNames = ["", "evening", "night", "indoor"];
export function actorLight(m: Manifest, background: string | undefined, tod: number | null) {
  const key = background?.match(/\/(b\d{6})\.png$/i)?.[1].toLowerCase();
  return key && m.curves?.[key] ? key : (lightNames[tod ?? 0] ?? "");
}
// Actor updates share the last image cue, so a skip must identify the
// complete visual target as it stood at the moment the user tapped.
export function plateKey(r: RenderScene) {
  // After a clear, grading commands can prepare the next scene before
  // its image arrives (1001 PC19). They cannot change the empty target
  // or revive its skipped mask. A new image still has its own cue.
  if (!r.bg && !r.bgStems?.length && !Object.keys(r.sprites).some((k) => k !== "__grp")) return "empty";
  return JSON.stringify([r.bg, r.bgStems, r.filter, r.chroma, r.tod, r.sprites, r.positions, r.spriteStyle]);
}

export function arrangeActors(r: RenderScene, m: Manifest, keys: string[], getImage: Lookup) {
  const scope = r.scope;
  const figures = keys.map((name, i) => {
    const url = spriteUrl(m, scope, r.sprites[name].replace(/\.tga$/i, ""));
    const center = characterCenter(r.positions[name], i, keys.length);
    const style = r.spriteStyle[name];
    const alpha = (style?.alpha ?? 256) / 256;
    return {
      name,
      url,
      image: url ? getImage(url) : undefined,
      center,
      alpha,
      priority: style?.priority ?? 0,
      slot: style?.slot ?? i,
    };
  });
  // 0x40e15e assigns z=2+priority. 0x4422e3 inserts equal z before
  // previous handles, so higher actor IDs draw first. Sort after layout
  // to avoid changing the fallback positions of older saves.
  figures.sort((a, b) => a.priority - b.priority || b.slot - a.slot);

  return figures;
}
