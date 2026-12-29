import {
  createPersistence,
  StorageError,
  type StoragePort,
  type StorageFailure,
  type Manifest,
  type SaveBlob,
  type Scenario,
  type Thumbnail,
} from "../../src/engine";
import { newRoute } from "../../src/engine/core/flow";

export const scene = "1001",
  scenes = [scene],
  at = "2026-01-01T00:00:00.000Z";
export const manifest: Manifest = {
  scripts: { root: scenes },
  icScenes: [],
  movies: {},
  sprites: {},
  bgs: {},
  sound: { bgm: {}, se: {}, sample: "" },
};
export const program: Scenario = {
  entry: { 0: 0 },
  ops: [
    { t: "line", token: 1 },
    { t: "line", token: 2 },
  ],
};
export const save: SaveBlob = {
  version: 1,
  scene,
  scope: "root",
  idx: 0,
  at,
  cursor: { kind: "line", token: 1 },
  route: newRoute(),
  label: "test",
  sprites: {},
  bg: null,
  filter: null,
};

export class Memory {
  data = new Map<string, string>();
  writes = 0;
  failAt = 0;
  failure: StorageFailure = "quota";
  get(key: string) {
    return this.data.get(key) ?? null;
  }
  keys() {
    return [...this.data.keys()];
  }
  attempt() {
    if (++this.writes === this.failAt) throw new StorageError(this.failure);
  }
  set(key: string, value: string) {
    this.attempt();
    this.data.set(key, value);
  }
  remove(key: string) {
    this.attempt();
    this.data.delete(key);
  }
}
export function setup(durable = new Memory()) {
  const tab = new Memory(),
    rows = new Map<number, Thumbnail>(),
    events: string[] = [];
  let counter = 0;
  const lifecycle: { change(key: string | null): void; hide(): void } = { change: () => {}, hide: () => {} };
  const port: StoragePort = {
    durable,
    tab,
    now: () => at,
    randomBytes: (length) => new Uint8Array(length).fill(++counter),
    changed: (kind, key) => {
      events.push(kind + " " + key);
    },
    subscribe(change, hide) {
      Object.assign(lifecycle, { change, hide });
      return () => {};
    },
    thumbnails: {
      async put(slot, row) {
        rows.set(slot, row);
      },
      async get(slot) {
        return rows.get(slot);
      },
      async discard(slot) {
        if (slot === undefined) rows.clear();
        else rows.delete(slot);
      },
    },
  };
  const db = createPersistence(port, () => ({
    readProgram: async () => program,
    readScript: async () => ",first,second",
    cancel() {},
  }));
  return { db, port, durable, tab, rows, events, lifecycle };
}
