export const pcm24Bytes = 3;
export const pcm24Scale = 0x800000;

export function pcm24(bytes: Uint8Array, offset: number) {
  return (bytes[offset] << 8 | bytes[offset + 1] << 16 | bytes[offset + 2] << 24) >> 8;
}
