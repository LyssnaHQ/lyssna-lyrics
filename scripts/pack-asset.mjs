import { gzipSync } from "node:zlib";

// Smaller deflate blocks adapt better as the data changes between sections
// of the reading table, CSS and SVG shapes. Workers still use standard gzip.
export function packAsset(source) {
  return gzipSync(source, { level: 9, memLevel: 7 }).toString("base64");
}
