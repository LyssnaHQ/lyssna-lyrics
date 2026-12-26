import { buffer } from "node:stream/consumers";
import { constants, createGzip } from "node:zlib";

// Give each section its own Huffman codes without resetting the sliding
// window or adding another gzip header. The browser still opens one stream.
export async function packAsset(sections) {
  const gzip = createGzip({ level: 9, memLevel: 9 });
  const result = buffer(gzip);
  for (let index = 0; index < sections.length; index++) {
    if (index) gzip.flush(constants.Z_BLOCK);
    gzip.write(sections[index]);
  }
  gzip.end();
  return (await result).toString("base64");
}
