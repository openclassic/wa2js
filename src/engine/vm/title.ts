import { completion } from "../core/endings.ts";
import { movieUrl, type Manifest } from "../core/media.ts";
import type { Persistence } from "../persistence/index.ts";
export type TitlePanel = "load" | "chapter" | "extra" | null;
export function titleModel(db: Persistence, manifest: Manifest, panel: TitlePanel = null) {
  const auto = db.readAuto();
  return {
    panel,
    startup: movieUrl(manifest, 0),
    automatic: db.loadStartup(),
    chapters: completion(db.gameFlags()).chapters,
    auto: auto && { scene: auto.scene, preview: auto.route?.preview },
    stem: "assets/bgs/" + (auto && auto.scene < "2001" ? "ic" : "root") + "/T0000",
  };
}
export type TitleVM = Readonly<ReturnType<typeof titleModel>>;
export type TitleAction =
  | { type: "panel"; panel: TitlePanel }
  | { type: "startup"; open: boolean }
  | { type: "automatic" }
  | { type: "prepare" | "begin"; scene: string }
  | { type: "resumeAuto" | "newGame" };
