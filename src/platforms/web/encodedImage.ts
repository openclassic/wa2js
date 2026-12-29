import type { EncodedImage } from "../../engine/ports/storage.ts";

export async function bytes(image: Blob): Promise<EncodedImage | undefined> {
  const mime = image.type;
  if (mime === "image/webp" || mime === "image/jpeg")
    return { mime, bytes: new Uint8Array(await image.arrayBuffer()) };
}
export function blob(image: EncodedImage) {
  return new Blob([image.bytes], { type: image.mime });
}
