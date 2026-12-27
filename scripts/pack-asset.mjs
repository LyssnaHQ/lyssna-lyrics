import { buffer } from "node:stream/consumers";
import { constants, createGzip, gunzipSync } from "node:zlib";
import { repack } from "./deflate-plan.mjs";

// Give each section its own Huffman codes without resetting the sliding
// window or adding another gzip header. The browser still opens one stream.
export async function packAsset(sections) {
  const chunks = sections.map(value => Buffer.isBuffer(value) ? value : Buffer.from(value));
  const gzip = createGzip({ level: 9, memLevel: 9 });
  const result = buffer(gzip);
  for (let index = 0; index < chunks.length; index++) {
    if (index) gzip.flush(constants.Z_BLOCK);
    gzip.write(chunks[index]);
  }
  gzip.end();
  const original = await result;
  const input = Buffer.concat(chunks);
  const packed = repack(input, chunks, original);
  if (packed !== original && !gunzipSync(packed).equals(input))
    throw new Error("Repacked asset does not match the source");
  return packed.toString("base64");
}
