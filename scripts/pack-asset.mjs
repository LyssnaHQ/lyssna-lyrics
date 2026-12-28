import { buffer } from "node:stream/consumers";
import { constants, createGzip, deflateRawSync, gunzipSync, gzipSync } from "node:zlib";
import { repack } from "./deflate-plan.mjs";

export async function packAsset(sections) {
  return (await packBytes(sections)).toString("base64");
}

// Give each section its own Huffman codes without resetting the sliding
// window or adding another gzip header. The browser still opens one stream.
export async function packBytes(sections) {
  const chunks = sections.map(value => Buffer.isBuffer(value) ? value : Buffer.from(value));
  const gzip = createGzip({ level: 9, memLevel: 9 });
  const result = buffer(gzip);
  for (let index = 0; index < chunks.length; index++) {
    if (index) gzip.flush(constants.Z_BLOCK);
    gzip.write(chunks[index]);
  }
  gzip.end();
  return checkedGzip(Buffer.concat(chunks), chunks, await result);
}

// Standalone downloads keep their binary gzip format and integrity checks.
export function packFile(source, blockSize) {
  const input = Buffer.isBuffer(source) ? source : Buffer.from(source);
  return checkedGzip(input, [input], gzipSync(input, { level: 9 }), blockSize);
}

// End at a byte boundary without closing the stream. Fragments never
// reference earlier input, so unchanged sections can be cached separately.
export function packFragment(input, blockSize) {
  const native = deflateRawSync(input, { level: 9, finishFlush: constants.Z_FULL_FLUSH });
  return repack(input, [input], native, blockSize, { fragment: true });
}

function checkedGzip(input, chunks, original, blockSize) {
  const packed = repack(input, chunks, original, blockSize);
  if (packed !== original && !gunzipSync(packed).equals(input))
    throw new Error("Repacked asset does not match the source");
  return packed;
}
