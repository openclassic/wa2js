export function utf8Length(text: string) {
  let size = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    size += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
  }
  return size;
}
