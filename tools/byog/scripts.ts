import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hash, write } from "./media.ts";
import { compile } from "./compiler.ts";
import { declarations, auxiliary, lscr, decodeText, tokens } from "./native.ts";
export function scripts(master: string, lang: "ja" | "zh") {
  const oracle = master + "/oracle/";
  const { m, voices } = JSON.parse(fs.readFileSync(oracle + "media.json", "utf8"));
  // The patch reassigns Han slots. Reject a different atlas instead of silently applying this table to it.
  if (fs.existsSync(oracle + "root/ck-gal"))
    assert.equal(
      hash(fs.readFileSync(oracle + "root/fon/14pt本体.tga")),
      "7906affe61cb101cfd3a75c2a7314e503e16bf2fcca5f7dea501c7a89e85dc94",
      "Unsupported Chinese glyph atlas",
    );
  const integrity: Record<string, string> = {};
  function emit(name: string, s: string) {
    write(master + "/data/" + name, s);
    integrity[name] = "sha256-" + createHash("sha256").update(s).digest("base64");
  }
  const locales: Partial<Record<"zh" | "ja", string>> = {};
  const primary = lang === "ja" ? "root/script" : "root/ck-gal";
  function bank(name: string, locale?: "ja" | "zh") {
    const active = locale === lang;
    const prefix = active ? "scripts/root" : "locales/" + locale;
    if (locale) {
      locales[locale] = prefix;
      assert(
        fs.existsSync(oracle + "root/" + (locale === "ja" ? "fnt" : "fon")),
        "Missing font bank for " + locale,
      );
    }
    const dir = oracle + name + "/",
      files = fs.readdirSync(dir);
    const ids = files
      .filter((f) => f.endsWith(".bnr"))
      .map((f) => f.slice(0, -4))
      .sort();
    assert.equal(ids.length, name.startsWith("ic") ? 31 : 187);
    const functionsById = new Map(
      files
        .filter((f) => /\.fnc$/i.test(f))
        .flatMap((f) => declarations(fs.readFileSync(dir + f)))
        .map((fn) => [fn.id, fn]),
    );
    const aux = Object.fromEntries(
      files
        .filter((f) => /\.(fnc|dat|vrb)$/i.test(f))
        .map((f) => [f, auxiliary(f, fs.readFileSync(dir + f))]),
    );
    write(dir + "definitions.json", JSON.stringify(aux));
    let lines = 0,
      calls = 0;
    for (const id of ids) {
      const b = fs.readFileSync(dir + id + ".bnr"),
        native = lscr(b);
      const text = decodeText(
        fs.readFileSync(dir + id + ".txt"),
        name.endsWith("ck-gal") ? "zh" : "ja",
      );
      const listing = native.statements.map(({ offset, words }) => {
        const functions = tokens(words)
          .filter((t) => t.tag === 4)
          .map((t) => {
            const fn = functionsById.get(t.arg);
            assert(fn, "Undeclared native function " + t.arg + " in " + id);
            return { offset: offset + t.at * 4, id: t.arg, wait: fn.wait };
          });
        calls += functions.length;
        return { offset, words, functions };
      });
      write(dir + id + ".json", JSON.stringify({ ...native, statements: listing }));
      if (locale) {
        if (!active) {
          assert(
            b.equals(fs.readFileSync(oracle + primary + "/" + id + ".bnr")),
            id + " locale bytecode differs",
          );
          const current = fs.readFileSync(master + "/data/scripts/root/" + id + ".txt", "utf8");
          assert.equal(
            text.split(",").length,
            current.split(",").length,
            id + " locale token count differs",
          );
        }
        emit(prefix + "/" + id + ".txt", text);
      }
      if (active) {
        const program = compile(id, native, text.split(","), voices);
        lines += program.ops.filter((o) => o.t === "line").length;
        emit("scenario/" + id + ".json", JSON.stringify(program));
      }
    }
    console.log({ name, scripts: ids.length, lines, calls });
    return ids;
  }
  const icScenes = bank("ic/script");
  const root = bank(primary, lang);
  const other = lang === "zh" ? "root/script" : "root/ck-gal";
  if (fs.existsSync(oracle + other))
    assert.deepEqual(bank(other, lang === "zh" ? "ja" : "zh"), root);
  write(
    master + "/data/manifest.json",
    JSON.stringify({ ...m, lang, locales, scripts: { root }, icScenes, integrity }),
  );
}
