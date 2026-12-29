import type { Paint, Lookup, Pass } from "../ports/stage.ts";
import type { WeatherField } from "./weatherField.ts";
export interface Plate {
  background?: Paint;
  actors: Paint[];
  field?: WeatherField;
  split: boolean;
}
// Only logical paints advance a field. A shared rear copies the already
// advanced positions and buffer recovery replays the recorded items.
export function platePass(
  plate: Plate,
  lookup: Lookup,
  ticks: number,
  target: "front" | "back",
  copy = false,
): Pass {
  const { background, actors, field, split } = plate;
  const items: Paint[] = background ? [background] : [];
  if (split || copy) field?.behind(items, lookup, ticks, copy);
  items.push(...actors);
  if (target === "back" && !copy) field?.above(items, lookup, ticks, split);
  return { op: "plate", target, items };
}
