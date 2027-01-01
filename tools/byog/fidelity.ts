import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hash } from "./media.ts";
import { lscr, tokens, declarations } from "./native.ts";

type Member = { scope: string; f?: string; name?: string; hash: string };
type Listing = Omit<ReturnType<typeof lscr>, "statements"> & {
  statements: {
    offset: number;
    words: number[];
    functions: { id: number; offset: number; wait: number }[];
  }[];
};

// A runtime projection may omit entire native subroutines. Audit the private
// disassembly independently, including bytes after the final statement.
export function verifyListing(raw: Buffer, listing: Listing, waits: Map<number, number>) {
  const native = lscr(raw);
  assert.deepEqual(listing.labels, native.labels);
  let offset = raw.readUInt32LE(4),
    calls = 0;
  const check = (value: number) => {
    assert.equal(raw.readInt32LE(offset), value, "LSCR word at " + offset);
    offset += 4;
  };
  for (const statement of listing.statements) {
    assert.equal(statement.offset, offset);
    const functions = tokens(statement.words)
      .filter((t) => t.tag === 4)
      .map((t) => {
        assert(waits.has(t.arg), "Unknown FNC id " + t.arg);
        return { id: t.arg, offset: offset + 4 * t.at, wait: waits.get(t.arg) };
      });
    assert.deepEqual(statement.functions, functions);
    calls += functions.length;
    statement.words.forEach(check);
    check(6);
    check(30);
  }
  assert.deepEqual(listing.tail, native.tail);
  listing.tail.forEach(check);
  assert.equal(offset, raw.length);
  return calls;
}

export function verifyFidelity(root: string) {
  const dir = path.join(root, "oracle");
  const members: Member[] = JSON.parse(fs.readFileSync(path.join(dir, "members.json"), "utf8"));
  const banks = new Map<string, Map<number, number>>();
  const counts: Record<string, number> = {};
  let calls = 0;
  for (const { scope, f, name, hash: digest } of members) {
    if (!name || !/\.(bmp|tga|psh|ani|amp|bnr|txt|vrb|fnc|dat)$/i.test(name)) continue;
    const bank = f ? f.slice(0, -4).toLowerCase() : "loose";
    assert(
      /^(root|ic)$/.test(scope) &&
        /^(char|bak|grp|loose|script|ck-gal|fon|fnt)$/.test(bank) &&
        !/[\\/]/.test(name),
    );
    const folder = path.join(dir, scope, bank),
      file = path.join(folder, name);
    const b = fs.readFileSync(file);
    assert.equal(hash(b), digest, file);
    const ext = path.extname(name).toLowerCase();
    counts[ext] = (counts[ext] ?? 0) + 1;
    if (ext !== ".bnr") continue;
    let waits = banks.get(folder);
    if (!waits) {
      waits = new Map();
      for (const fnc of fs.readdirSync(folder).filter((x) => /\.fnc$/i.test(x)))
        for (const fn of declarations(fs.readFileSync(path.join(folder, fnc))))
          waits.set(fn.id, fn.wait);
      banks.set(folder, waits);
    }
    calls += verifyListing(
      b,
      JSON.parse(fs.readFileSync(file.slice(0, -4) + ".json", "utf8")),
      waits,
    );
  }
  console.log("Verified native sources", root, counts, "calls", calls);
}
