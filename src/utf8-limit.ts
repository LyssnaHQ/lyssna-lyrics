let encoder: TextEncoder | undefined;
let scratch: Uint8Array | undefined;

// Each UTF-16 code unit needs one to three UTF-8 bytes. Only encode
// near a limit, and let encodeInto stop at a code point boundary.
export function exceedsUtf8Limit(text: string, limit: number) {
  if (text.length * 3 <= limit) return false;
  if (text.length > limit) return true;

  encoder ??= new TextEncoder();
  const bytes = limit <= 4096 ? scratch ??= new Uint8Array(4096) : new Uint8Array(65_536);
  let start = 0;
  while (start < text.length) {
    const { read, written } = encoder.encodeInto(text.slice(start), bytes);
    start += read;
    limit -= written;
    if (text.length - start > limit) return true;
  }
  return false;
}
