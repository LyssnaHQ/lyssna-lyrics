// Private builds keep the compressed dictionary and code in separate
// cache entries. Return views in DEFLATE order without copying the bytes.
export function engineParts(code: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>, sizes: number[]) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let a = 0, b = 0;
  for (let i = 0; i < sizes.length; i += 2) {
    parts.push(code.subarray(a, a + sizes[i]), data.subarray(b, b + sizes[i + 1]));
    a += sizes[i];
    b += sizes[i + 1];
  }
  parts.push(code.subarray(a));
  return parts;
}
