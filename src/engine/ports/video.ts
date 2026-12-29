export type Film = { owner: "startup" | "gallery" | "story"; key: number; id: string; active: boolean };
export type VideoProgress = {
  seconds: number;
  duration: number;
  rate: number;
  lastRange?: readonly [number, number];
  paused: boolean;
  seeking: boolean;
};
export type VideoEvent = Pick<Film, "owner" | "key"> &
  (
    | { type: "playing" | "waiting" | "blocked" | "failed" | "unsupported" | "ended" }
    | { type: "progress"; progress: VideoProgress }
  );
export interface VideoPort {
  set(film: Film | null): void;
  command(key: number, op: "play" | "retry" | "pause" | "skip"): void;
  listen(receive: (event: VideoEvent) => void): () => void;
}
