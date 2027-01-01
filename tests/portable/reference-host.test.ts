import { test, expect } from "vite-plus/test";
import { readFileSync } from "node:fs";
import { journey } from "./referenceHost";
test("two cold journeys produce identical saves, events, accepted render plans and view models", async () => {
  const read = (path: string) => readFileSync("asset-pack/data/" + path, "utf8");
  const one = await journey(read);
  expect([one.opening, one.line]).toEqual(["「啊…」", "终于，还是下起来了。"]);
  expect(one.frames.length).toBeGreaterThan(2);
  expect(one.models.some((m) => m.replay)).toBe(true);
  expect(one.preview.counts.decisions).toBeGreaterThan(0);
  expect(await journey(read)).toEqual(one);
});
