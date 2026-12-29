export interface KeyValuePort {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): readonly string[];
}
export type StorageFailure = "quota" | "denied" | "unavailable" | "io";
export class StorageError extends Error {
  readonly failure: StorageFailure;
  constructor(failure: StorageFailure) {
    super(failure);
    this.failure = failure;
  }
}
export const isQuota = (e: unknown) => e instanceof StorageError && e.failure === "quota";
export interface BlobStorePort<T> {
  get(slot: number): Promise<T | undefined>;
  put(slot: number, row: T): Promise<void>;
  discard(slot?: number): Promise<void>;
}
export type EncodedImage = { mime: "image/webp" | "image/jpeg"; bytes: Uint8Array<ArrayBuffer> };
export type Thumbnail = { revision: string | null; at: string; image: EncodedImage };
export type ThumbnailStorePort = BlobStorePort<Thumbnail>;
export type StorageChangeKind = "manual" | "auto" | "settings" | "progress" | "import";
export type StorageChangeDetail = { kind: StorageChangeKind; key: string | null; timestamp: number };
export interface StoragePort {
  durable: KeyValuePort;
  tab: KeyValuePort;
  thumbnails?: ThumbnailStorePort;
  changed(kind: StorageChangeKind, key: string | null): void;
  subscribe?(onExternalChange: (key: string | null) => void, onHide: () => void): () => void;
  now(): string;
  randomBytes(length: number): Uint8Array;
  navigation?(): string | undefined;
  choiceNonce?(): unknown;
  setChoiceNonce?(nonce: string | null): void;
}
export function nonce(host: StoragePort) {
  const bytes = host.randomBytes(16).slice();
  return new Uint32Array(bytes.buffer).join("-");
}
