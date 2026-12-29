const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function encodeBase64(bytes: Uint8Array) {
  let result = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const value = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    result +=
      alphabet[value >>> 18] +
      alphabet[(value >>> 12) & 63] +
      (i + 1 < bytes.length ? alphabet[(value >>> 6) & 63] : "=") +
      (i + 2 < bytes.length ? alphabet[value & 63] : "=");
  }
  return result;
}

// Old read receipts accept ASCII whitespace and omitted padding.
// Strict file formats additionally compare the re-encoded spelling.
export function decodeBase64(raw: string) {
  let value = raw.replace(/[\t\n\f\r ]/g, "");
  if (value.length % 4 === 0) value = value.replace(/==?$/, "");
  if (value.length % 4 === 1) throw new Error("Invalid Base64");
  const bytes = new Uint8Array(Math.floor((value.length * 3) / 4));
  let bits = 0,
    buffer = 0,
    index = 0;
  for (const char of value) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) throw new Error("Invalid Base64");
    buffer = (buffer << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = buffer >>> bits;
    }
  }
  return bytes;
}
