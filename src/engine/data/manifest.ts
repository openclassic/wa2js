import { assetScope, scopeOrder, type Manifest } from "../core/media.ts";
import { interludeAssets } from "../core/interludeScript.ts";
export { assetScope, movieUrl, musicUrls, soundUrl, voiceUrl, type Manifest } from "../core/media.ts";
// The client resolves names on a case-insensitive filesystem. Keep the real
// archive spelling in the URL so that the same assets work on Linux servers.
const fileIndexes = new WeakMap<string[], Map<string, string>>();
function lookup(names: string[] | undefined, name: string) {
  if (!names) return;
  let index = fileIndexes.get(names);
  if (!index) {
    index = new Map(names.map((file) => [file.toLowerCase(), file]));
    fileIndexes.set(names, index);
  }
  return index.get(name.toLowerCase());
}

// Both clients search the root picture archive before IC, even in chapter
// 1001. The audio bank selector is separate.
export function spriteUrl(m: Manifest, _scope: string, name: string): string | null {
  for (const sc of ["root", "ic"]) {
    const file = lookup(m.sprites[sc], name);
    if (file) return `assets/sprites/${sc}/${encodeURIComponent(file)}.png`;
  }
  return null;
}

export function bgUrl(m: Manifest, scope: string, name: string): string | null {
  // Old saves include gallery thumbnails as the first fallback. Never draw
  // one in place of a full-resolution background.
  if (/^tv\d+$/i.test(name)) return null;
  const order = /^b\d+$/i.test(name)
    ? ["bak", "ic_bak"]
    : /^[vh]\d+$/i.test(name)
      ? ["patch", "root", "ic"]
      : ["patch", ...scopeOrder(m, scope)];
  for (const sc of order) {
    const file = lookup(m.bgs[sc], name);
    if (file) return `assets/bgs/${sc}/${encodeURIComponent(file)}.png`;
  }
  return null;
}

export function sceneryPreview(m: Manifest, scene: string, name: string) {
  if (!/^b\d+$/i.test(name)) return null;
  const original = bgUrl(m, assetScope(m, scene), name);
  if (!original) return null;
  return {
    original,
    url: m.savePreviews
      ? original.replace("assets/bgs/", "assets/save-previews/").replace(/\.png$/, ".webp")
      : original,
  };
}

export function cardFiles(label: number, m: Manifest, scope: string) {
  return interludeAssets(label).map((name) => bgUrl(m, scope, name));
}
