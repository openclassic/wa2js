import { musicUrls, type Manifest } from "../core/media.ts";

// WA2.exe and WA2_chs.exe share the title menu across chapters. Both
// calls to 0x40fb80 at 0x4268b3 and 0x4277c1 request BGM_031_A/B.
export const TITLE_BGM_TRACK = 31;
export const TITLE_BGM_FADE_IN_MS = 1200;
export const TITLE_BGM_FADE_OUT_MS = 300;

export interface TitleBgmAudio {
  state(): { bgm: string | null };
  playBgm(url: string, fadeMs?: number, tail?: string, loop?: boolean, vol?: number): unknown;
  stop(key: string, fadeMs?: number): void;
  resume(): void;
}

export interface TitleBgmContext {
  screen: "boot" | "title" | "game";
  overlay: "gallery" | "settings" | "manual" | null;
  galleryTrack?: string;
  galleryMovie?: boolean;
  startupMovie: boolean;
  bgmVolume: number;
  manifest: Manifest | null;
}

export function titleBgmUrls(manifest: Manifest | null): [string, string?] | null {
  if (!manifest) return null;
  const [url, tail] = musicUrls(manifest, "root", TITLE_BGM_TRACK);
  return url ? [url, tail] : null;
}

export class TitleBgmController {
  private readonly player: TitleBgmAudio;
  private activeUrl: string | null = null;
  private wanted: [string, string?] | null = null;

  constructor(player: TitleBgmAudio) {
    this.player = player;
  }

  private ensurePlaying([url, tail]: [string, string?]) {
    if (this.activeUrl === url && this.player.state().bgm === url) return;
    this.activeUrl = url;
    void this.player.playBgm(url, TITLE_BGM_FADE_IN_MS, tail, true, 1);
  }

  sync(ctx: TitleBgmContext) {
    const inGallery = ctx.overlay === "gallery";
    const movie = ctx.startupMovie || (inGallery && ctx.galleryMovie);
    const track = inGallery ? ctx.galleryTrack : undefined;
    // The Music Room can take over track 31 itself without replacing the channel.
    if (track === this.activeUrl) this.activeUrl = null;
    const urls =
      ctx.screen === "title" && !movie && track === undefined && ctx.bgmVolume > 0
        ? titleBgmUrls(ctx.manifest)
        : null;

    this.wanted = urls;
    if (!urls) {
      this.stop(movie ? 0 : TITLE_BGM_FADE_OUT_MS);
      return;
    }
    this.ensurePlaying(urls);
  }

  unlock() {
    this.player.resume();
    if (this.wanted) this.ensurePlaying(this.wanted);
  }

  stop(fadeMs = TITLE_BGM_FADE_OUT_MS) {
    this.wanted = null;
    if (!this.activeUrl) return;
    const owned = this.activeUrl;
    this.activeUrl = null;
    if (this.player.state().bgm === owned) {
      this.player.stop("bgm", fadeMs);
    }
  }
}
