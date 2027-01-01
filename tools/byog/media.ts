import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { archive, wav } from "./archive.ts";
import { animation, image } from "./images.ts";
import type { Manifest } from "../../src/engine/core/media.ts";

export const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
export function write(file: string, b: Buffer | string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, b);
}
// PAK indices identify files, but only the suffix determines playback order.
export function bgmTracks(entries: { name: string; stem: string }[]) {
  const tracks: Record<number, string[]> = {};
  const parts = new Map<number, { digits: string; A?: string; B?: string }>();
  for (const { name, stem } of entries) {
    const match = /^BGM_(\d+)(?:_([AB]))?\.ogg$/i.exec(name);
    assert(match, "Invalid BGM member " + name);
    const [, digits, suffix] = match;
    const id = Number(digits);
    assert(Number.isSafeInteger(id) && !tracks[id], "Duplicate BGM " + name);
    if (!suffix) {
      assert(!parts.has(id), "Ambiguous BGM " + name);
      tracks[id] = [stem];
      continue;
    }
    const pair = parts.get(id) ?? { digits };
    const part = suffix.toUpperCase() as "A" | "B";
    assert(pair.digits === digits && !pair[part], "Ambiguous BGM " + name);
    pair[part] = stem;
    parts.set(id, pair);
  }
  for (const [id, { A, B }] of parts) {
    assert(A && B, "Incomplete BGM " + id);
    tracks[id] = [A, B];
  }
  return tracks;
}

export function media(source: string, master: string) {
  const assets = master + "/assets/",
    oracle = master + "/oracle/";
  const inventory: object[] = [],
    voices: Record<string, string> = {};
  const m: Required<
    Pick<Manifest, "bgs" | "sprites" | "movies" | "animations" | "curves" | "sound">
  > = {
    bgs: {},
    sprites: {},
    movies: {},
    animations: {},
    curves: {},
    sound: { se: {}, bgm: {}, sample: "", voiceRoles: {} },
  };
  const inputs = new Set<string>();
  function picture(
    original: string,
    kind: "bgs" | "sprites",
    bank: string,
    name: string,
    b: Buffer,
  ) {
    const base = name.slice(0, -4),
      ext = name.slice(-3).toLowerCase();
    const target = kind + "/" + bank + "/" + base + "." + ext;
    assert(!inputs.has(target.toLowerCase()), target);
    inputs.add(target.toLowerCase());
    const { width, height, depth } = image(b, ext === "bmp");
    write(assets + target, b);
    // Keep the complete member, including palette, descriptor and fourth plane.
    const raw = oracle + original + "/" + name;
    fs.mkdirSync(path.dirname(raw), { recursive: true });
    fs.copyFileSync(assets + target, raw, fs.constants.COPYFILE_FICLONE);
    const list = (m[kind][bank] ??= []);
    if (!list.includes(base)) list.push(base);
    if (base === "f0040" && ext === "bmp") list.push(base + "_mask");
    return { target, width, height, depth };
  }
  let packs = 0;
  for (const scope of ["ic", "root"]) {
    const ic = scope === "ic",
      dir = ic ? path.join(source, "IC") : source;
    const files = fs.readdirSync(dir).sort();
    assert.equal(new Set(files.map((f) => f.toLowerCase())).size, files.length);
    for (const f of files) {
      const file = path.join(dir, f),
        kind = f.slice(0, -4).toLowerCase();
      if (/^mv\d\d[01]\.pak$/i.test(f)) {
        const key = (ic ? "ic" : "") + kind.slice(2);
        const b = fs.readFileSync(file);
        assert.equal(b.toString("hex", 0, 16), "3026b2758e66cf11a6d900aa0062ce6c");
        m.movies[key] = "assets/movies/" + f.slice(0, -4) + ".mp4";
        write(assets + "movies/" + f.slice(0, -4) + ".wmv", b);
        inventory.push({ scope, f, hash: hash(b) });
        packs++;
        continue;
      }
      if (!/^(bgm|se|voice|grp|char|bak|fon|fnt|script|ck-gal)\.pak$/i.test(f)) continue;
      packs++;
      console.log(scope, f);
      const roles = [];
      const music = [];
      for (const { data: b, entry } of archive(file)) {
        const { index, name } = entry,
          ext = path.extname(name).toLowerCase(),
          base = name.slice(0, -4);
        if ([".scc", ".db"].includes(ext)) continue;
        let meta: object = {};
        if (kind === "voice" || kind === "bgm" || kind === "se") {
          const stem = (kind === "voice" ? "v" : kind) + String(index).padStart(5, "0");
          if (ext === ".wav") meta = wav(b);
          else
            assert(
              ext === ".ogg" &&
                b.toString("ascii", 0, 4) === "OggS" &&
                b.subarray(0, 80).includes("vorbis"),
            );
          write(assets + "audio/" + kind + "/" + scope + "/" + stem + ext, b);
          if (kind === "voice") {
            voices[name] = scope + "/" + stem;
            roles.push(Number(name.match(/_(\d\d)\D*\.OGG$/)?.[1] ?? 255));
          } else if (kind === "bgm") music.push({ name, stem });
          else {
            const id = Number(name.match(/_(\d+)/)?.[1]);
            assert(Number.isInteger(id));
            (m.sound.se[scope] ??= {})[id] = stem;
          }
        } else if (["fon", "fnt", "script", "ck-gal"].includes(kind)) {
          write(oracle + scope + "/" + kind + "/" + name, b);
          if (ext === ".tga") {
            const { width, height, depth } = image(b);
            meta = { width, height, depth };
          }
        } else if ([".bmp", ".tga"].includes(ext)) {
          meta = picture(
            scope + "/" + kind,
            kind === "char" ? "sprites" : "bgs",
            kind === "bak" ? (ic ? "ic_bak" : "bak") : scope,
            name,
            b,
          );
        } else {
          assert([".amp", ".ani", ".psh"].includes(ext), name);
          write(oracle + scope + "/" + kind + "/" + name, b);
          if (ext === ".amp" && !ic) m.curves[base.toLowerCase()] = [...b];
          if (ext === ".ani")
            m.animations[base] = animation(b);
        }
        inventory.push({ scope, f, ...entry, ...meta, hash: hash(b) });
      }
      if (kind === "bgm") m.sound.bgm[scope] = bgmTracks(music);
      if (kind === "voice") m.sound.voiceRoles![scope] = Buffer.from(roles).toString("base64");
    }
    for (const name of fs.existsSync(dir + "/grp") ? fs.readdirSync(dir + "/grp") : []) {
      if (!/\.tga$/i.test(name)) continue;
      const b = fs.readFileSync(path.join(dir, "grp", name));
      inventory.push({
        scope,
        name,
        hash: hash(b),
        ...picture(scope + "/loose", "bgs", ic ? "ic_patch" : "patch", name, b),
      });
    }
    if (fs.existsSync(dir + "/mv000.ass"))
      fs.copyFileSync(dir + "/mv000.ass", oracle + scope + "/mv000.ass");
  }
  m.sound.sample = voices["2003_0000_03.OGG"];
  console.log({ packs, members: inventory.length, voices: Object.keys(voices).length });
  write(oracle + "members.json", JSON.stringify(inventory));
  write(oracle + "media.json", JSON.stringify({ m, voices }));
  return { m, voices };
}
