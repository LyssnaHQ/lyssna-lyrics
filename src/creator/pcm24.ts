export const pcm24Bytes = 3;
export const pcm24Scale = 0x800000;

export function pcm24(bytes: Uint8Array, offset: number) {
  return (bytes[offset] << 8 | bytes[offset + 1] << 16 | bytes[offset + 2] << 24) >> 8;
}

// Float32 input scaled by a power of two leaves enough precision to
// round half steps toward +Infinity before the signed 24-bit clamp.
export function quantizePcm24(sample: number) {
  return Math.max(-pcm24Scale, Math.min(pcm24Scale - 1, Math.floor(sample * pcm24Scale + 0.5)));
}
