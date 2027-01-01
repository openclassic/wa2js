import { test, expect } from "vite-plus/test";
import { sceneTextPath } from "../../src/engine/data/sceneLibrary.ts";
import { verifyListing } from "../../tools/byog/fidelity.ts";
import { lscr } from "../../tools/byog/native.ts";

test("locale paths support either default and legacy manifests", () => {
  expect(sceneTextPath({}, "1001")).toBe("scripts/root/1001.txt");
  for (const lang of ["ja", "zh"] as const) {
    const other = lang === "ja" ? "zh" : "ja";
    const m = { lang, locales: { [lang]: "scripts/root" } };
    expect(sceneTextPath(m, "1001")).toBe("scripts/root/1001.txt");
    expect(() => sceneTextPath(m, "1001", other)).toThrow();
    expect(
      sceneTextPath({ ...m, locales: { ...m.locales, [other]: "locales/" + other } }, "1001", other),
    ).toBe("locales/" + other + "/1001.txt");
  }
});
test("private LSCR audit covers visual operands, FNC ids, waits and the final return", () => {
  const words = [20, 1, 0, 20, 5, 3, -1, 5, 3, 0, 4, 143, 6, 30, 5, 3, 37000, 4, 196, 6, 30, 0, 1];
  const b = Buffer.alloc(4 + words.length * 4);
  b.write("LSCR");
  words.forEach((v, i) => b.writeInt32LE(v, 4 + i * 4));
  const parsed = lscr(b);
  const listing = {
    ...parsed,
    statements: parsed.statements.map((s, i) => ({
      ...s,
      functions: [{ id: i ? 196 : 143, offset: i ? 72 : 44, wait: 1 }],
    })),
  };
  const verify = () =>
    verifyListing(
      b,
      listing,
      new Map([
        [143, 1],
        [196, 1],
      ]),
    );
  expect(verify()).toBe(2);
  listing.statements[0].words[2] = 0;
  expect(verify).toThrow();
  listing.statements[0].words[2] = -1;
  listing.statements[1].functions[0].wait = 0;
  expect(verify).toThrow();
  listing.statements[1].functions[0].wait = 1;
  listing.tail.pop();
  expect(verify).toThrow();
});
