import assert from "node:assert/strict";

export function atlasSize(data) {
  if (data.toString("ascii",8,16)==="WEBPVP8 ") return [data.readUInt16LE(26)&16383,data.readUInt16LE(28)&16383];
  if (data.toString("ascii",8,16)==="WEBPVP8X")
    return [data.readUIntLE(24,3)+1,data.readUIntLE(27,3)+1];
  if (data.toString("ascii",4,12)==="ftypavif") {
    const at=data.indexOf("ispe");
    assert(at>=4 && data.readUInt32BE(at-4)===20,"Missing AVIF spatial extents");
    return [data.readUInt32BE(at+8),data.readUInt32BE(at+12)];
  }
  assert.equal(data.toString("ascii",1,4),"PNG");
  return [data.readUInt32BE(16),data.readUInt32BE(20)];
}
