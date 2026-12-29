import { encodeBase64, decodeBase64 } from "../data/base64.ts";
import type { Weather } from "../core/weather.ts";

// Version 1 weather snapshot. The number of live particles bounds every
// read before decoding. The header carries kind/version, signed velocities,
// spawn counter, generator state and fractional simulation time.
export const flightHeader = 20;
export const flightStride = (kind: number) => (kind === 1 ? 15 : kind === 3 ? 14 : kind === 4 ? 25 : 23);
export function readFlight(w: Weather) {
  const live = w.live;
  if (
    ![1, 3, 4, 6].includes(w.kind) ||
    w.variant ||
    live === undefined ||
    !Number.isInteger(live) ||
    live < 0 ||
    live > 400 ||
    typeof w.flight !== "string"
  )
    return;
  const stride = flightStride(w.kind),
    size = flightHeader + live * stride;
  if (w.flight.length !== 4 * Math.ceil(size / 3)) return;
  try {
    const text = decodeBase64(w.flight);
    if (text.length !== size || encodeBase64(text) !== w.flight) return;
    const data = new DataView(text.buffer);
    if (
      data.getUint8(0) !== (16 | w.kind) ||
      data.getUint8(3) !== 0 ||
      Math.abs(data.getInt8(1)) > 100 ||
      Math.abs(data.getInt8(2)) > 100 ||
      !(Math.abs(data.getFloat64(12, true)) <= 1)
    )
      return;
    for (let i = flightHeader; i < size; i += stride) {
      if (w.kind === 4 || w.kind === 6) {
        const phase = data.getFloat32(i + 5, true);
        if (data.getUint8(i + 4) > 3 || !(Math.abs(phase) < 1024)) return;
        const a = data.getFloat32(i + 13, true),
          b = data.getFloat32(i + 17, true);
        if (w.kind === 4) {
          const factor = Math.abs(data.getFloat32(i + 21, true));
          if (!(a >= 100 && a < 1400 && Math.abs(b) < 120 && factor >= 0.4 && factor <= 2)) return;
        } else {
          const speed = data.getUint16(i + 21, true);
          if (!(Math.abs(a) < 65536 && Math.abs(b) < 65536 && speed >= 100 && speed < 500)) return;
        }
        continue;
      }
      const type = data.getUint8(i + 12);
      if (
        w.kind === 1
          ? type > 2 || data.getUint16(i + 13, true) >= 2304
          : !(type < 16 || (type >= 192 && type < 240) || type >= 248)
      )
        return;
      for (const offset of [i, i + 4]) if (!(Math.abs(data.getFloat32(offset, true)) < 4096)) return;
      for (const offset of [i + 8, i + 10]) {
        const speed = data.getUint16(offset, true);
        if (speed < 100 || speed > 3400) return;
      }
    }
    return data;
  } catch {
    return;
  }
}

interface Particle {
  x: number;
  y: number;
  type: number;
  phase: number;
  age: number;
  radius: number;
  angle: number;
  factor: number;
  scale: number;
  delta: number;
  speedX: number;
  speedY: number;
}
export function writeFlight(
  kind: number,
  vx: number,
  vy: number,
  ticks: number,
  roll: number,
  remainder: number,
  items: readonly Particle[],
) {
  const stride = flightStride(kind);
  const data = new DataView(new ArrayBuffer(flightHeader + stride * items.length));
  data.setUint8(0, 16 | kind);
  data.setInt8(1, vx);
  data.setInt8(2, vy);
  data.setUint32(4, ticks, true);
  data.setUint32(8, roll, true);
  data.setFloat64(12, remainder, true);
  let i = flightHeader;
  for (const p of items) {
    if (kind === 4 || kind === 6) {
      // Both radial effects truncate to integer stage coordinates.
      data.setInt16(i, p.x, true);
      data.setInt16(i + 2, p.y, true);
      data.setUint8(i + 4, p.type);
      data.setFloat32(i + 5, p.phase, true);
      data.setUint32(i + 9, p.age, true);
      if (kind === 4) {
        data.setFloat32(i + 13, p.radius, true);
        data.setFloat32(i + 17, p.angle, true);
        data.setFloat32(i + 21, p.factor, true);
      } else {
        data.setFloat32(i + 13, p.scale, true);
        data.setFloat32(i + 17, p.delta, true);
        data.setUint16(i + 21, Math.round(p.speedX * 200), true);
      }
      i += stride;
      continue;
    }
    data.setFloat32(i, p.x, true);
    data.setFloat32(i + 4, p.y, true);
    // All velocities are generated in multiples of 1/200.
    data.setUint16(i + 8, Math.round(p.speedX * 200), true);
    data.setUint16(i + 10, Math.round(p.speedY * 200), true);
    data.setUint8(i + 12, p.type);
    // Snow only needs the sine-table phase. Petals also use a 24-cell
    // atlas held for 2, 3 or 4 ticks, with combined period 2304.
    if (kind === 1) data.setUint16(i + 13, p.age % 2304, true);
    else data.setUint8(i + 13, p.age & 255);
    i += stride;
  }
  return encodeBase64(new Uint8Array(data.buffer));
}
