import { validSoundState } from "../core/sound.ts";
import { validSpriteStyle } from "../core/cast.ts";
import { MAX_LINES, MAX_UNITS } from "../core/rewind.ts";
import { readFlight } from "../render/weatherFlight.ts";
import { rainTicks } from "../core/weather.ts";
import { validLayerTimes } from "../core/overlays.ts";
import { NOTE_LENGTH } from "./keys.ts";
import type { SaveBlob } from "../core/save.ts";
const validNote = (v: unknown) =>
  typeof v === "string" && v.length <= NOTE_LENGTH && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(v);
const sceneId = (s: unknown) => typeof s === "string" && /^[1235]\d{3}(?:_\d+)*$/.test(s);
const isIndex = (v: number) => Number.isSafeInteger(v) && v >= 0;
const str = (v: unknown, limit = 128) => typeof v === "string" && v.length <= limit;
export const validFlags = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length <= 256 && v.every(isIndex);

/** Validate both local saves and external files before using any paths or game state. */
export function isSave(value: unknown): value is SaveBlob {
  if (!value || typeof value !== "object") return false;
  const b = value as SaveBlob;
  if (b.note !== undefined && !validNote(b.note)) return false;
  if (b.version != null && b.version !== 1) return false;
  if (
    !sceneId(b.scene) ||
    !["root", "root_jp", "ic"].includes(b.scope) ||
    !isIndex(b.idx) ||
    !str(b.label, 512) ||
    !str(b.at)
  )
    return false;
  const r = b.route;
  if (r && r.preview !== undefined && typeof r.preview !== "boolean") return false;
  if (
    r?.trail !== undefined &&
    (!r.trail ||
      typeof r.trail.id !== "string" ||
      !/^[a-f0-9]{24}$/.test(r.trail.id) ||
      !isIndex(r.trail.value) ||
      !r.trail.value)
  )
    return false;
  if (
    r != null &&
    (!Array.isArray(r.g) ||
      r.g.length !== 29 ||
      !r.g.every(Number.isSafeInteger) ||
      !Number.isSafeInteger(r.pick) ||
      !validFlags(r.flags) ||
      !Array.isArray(r.stack) ||
      r.stack.length > 32 ||
      !r.stack.every((f) => f && sceneId(f.scene) && isIndex(f.idx) && Number.isSafeInteger(f.pick)))
  )
    return false;
  if (b.version === 1 && (!r || !b.cursor)) return false;
  if (
    b.paragraph !== undefined &&
    (!isIndex(b.paragraph) || b.paragraph > 15 || b.cursor?.kind !== "line" || !b.scene.startsWith("5"))
  )
    return false;
  if (
    b.readOffset !== undefined &&
    (!isIndex(b.readOffset) || b.readOffset > 65536 || b.cursor?.kind !== "line" || !b.scene.startsWith("5"))
  )
    return false;
  if (b.cursor && (!["line", "movie", "choice"].includes(b.cursor.kind) || !isIndex(b.cursor.token)))
    return false;
  if (b.speaker != null && !isIndex(b.speaker)) return false;
  if (b.tod != null && !Number.isFinite(b.tod)) return false;
  if (b.chroma !== undefined && ![0, 255, 256].includes(b.chroma)) return false;
  if (b.zoom != null && (!Number.isFinite(b.zoom) || b.zoom < 0.1 || b.zoom > 10)) return false;
  if (b.exposure != null && (!isIndex(b.exposure) || b.exposure > 255)) return false;
  if (b.offsetY != null && (!Number.isFinite(b.offsetY) || Math.abs(b.offsetY) > 1440)) return false;
  if (b.clockMs !== undefined && (!Number.isFinite(b.clockMs) || b.clockMs < 0 || b.clockMs > 86400000))
    return false;
  if (b.layerTimes !== undefined && !validLayerTimes(b.layerTimes)) return false;
  const camera = b.camera;
  if (camera !== undefined) {
    const inBounds = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;
    const position = (p: { x: number; y: number }) =>
      p && inBounds(p.x, -3000, 3000) && inBounds(p.y, -3000, 3000);
    if (!position(camera) || !inBounds(camera.zoom, 1, 4)) return false;
    if (camera.paused !== undefined && typeof camera.paused !== "boolean") return false;
    if (
      camera.holdFrames !== undefined &&
      (!camera.paused || !inBounds(camera.holdFrames, 0, 10000) || camera.holdFrames === 0)
    )
      return false;
    if (camera.pan !== undefined && (!position(camera.pan) || !inBounds(camera.pan.frames, 0, 30000)))
      return false;
    if (
      camera.scale !== undefined &&
      (!camera.scale || !inBounds(camera.scale.zoom, 1, 4) || !inBounds(camera.scale.frames, 0, 30000))
    )
      return false;
  }
  if ((b.bg != null && !str(b.bg)) || (b.filter != null && !str(b.filter))) return false;
  if (
    b.bgStems != null &&
    (!Array.isArray(b.bgStems) || b.bgStems.length > 32 || !b.bgStems.every((x) => str(x)))
  )
    return false;
  if (
    !b.sprites ||
    typeof b.sprites !== "object" ||
    Array.isArray(b.sprites) ||
    Object.keys(b.sprites).length > 64 ||
    !Object.values(b.sprites).every((x) => str(x))
  )
    return false;
  if (b.spriteStyle !== undefined && !validSpriteStyle(b.spriteStyle, b.sprites)) return false;
  if (
    b.positions != null &&
    (typeof b.positions !== "object" ||
      Array.isArray(b.positions) ||
      Object.values(b.positions).some((x) => !isIndex(x) || x > 10))
  )
    return false;
  const w = b.weather;
  if (
    w != null &&
    (!isIndex(w.kind) ||
      (w.kind > 4 && w.kind !== 6) ||
      !isIndex(w.count) ||
      w.count > 512 ||
      ![w.sx, w.sy].every((x) => Number.isFinite(x) && Math.abs(x) <= 100) ||
      (w.filled !== undefined && typeof w.filled !== "boolean") ||
      (w.live !== undefined && (w.kind === 0 || !isIndex(w.live) || w.live > 400)) ||
      (w.flight !== undefined && !readFlight(w)) ||
      (w.rainTick !== undefined && (w.kind !== 0 || !isIndex(w.rainTick) || w.rainTick >= rainTicks)) ||
      (w.layer !== undefined && (!isIndex(w.layer) || w.layer > 2)) ||
      (w.depth !== undefined && (!isIndex(w.depth) || w.depth > 5)) ||
      (w.persistent !== undefined && typeof w.persistent !== "boolean") ||
      typeof w.enabled !== "boolean")
  )
    return false;
  if (b.sound !== undefined && !validSoundState(b.sound)) return false;
  if (b.history == null) return true;
  if (!Array.isArray(b.history) || b.history.length > 200) return false;
  let lines = 0,
    decisions = 0,
    units = 0;
  for (const h of b.history) {
    if (
      !h ||
      !str(h.text, 16384) ||
      !(h.speaker === null || str(h.speaker)) ||
      (h.voice != null &&
        !(typeof h.voice === "string" && /^assets\/audio\/voice\/(root|ic)\/[\w-]+\.ogg$/.test(h.voice)))
    )
      return false;
    const p = h.stop;
    if (p === undefined) continue;
    if (!p || typeof p !== "object" || "history" in p || p.version !== 1 || !isSave(p)) return false;
    if (p.cursor?.kind === "line") {
      if (++lines > MAX_LINES || (h.voice ?? null) !== (p.sound?.voice0?.url ?? null)) return false;
    } else if (p.cursor?.kind === "choice") {
      if (++decisions > 1 || h.speaker !== null || h.voice || !h.text.startsWith("▶ ")) return false;
    } else return false;
    units += JSON.stringify(p).length;
    if (units > MAX_UNITS) return false;
  }
  return true;
}
export function exportSave(save: SaveBlob): string {
  return JSON.stringify({ format: "wa2-web", version: 1, save });
}
