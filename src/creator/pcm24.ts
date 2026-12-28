export const pcm24Bytes = 3;
export const pcm24Scale = 0x800000;

export function pcm24(bytes: Uint8Array, offset: number) {
  return (bytes[offset] << 8 | bytes[offset + 1] << 16 | bytes[offset + 2] << 24) >> 8;
}

const packedViews = new WeakMap<Uint8Array, DataView>();

// Waveform bins and gaps can split a tile into many ranges. Reuse the view
// without retaining the samples. Fall back to the byte decoder for truncated
// tiles, where out-of-bounds bytes have always behaved like zeros.
export function pcmView(bytes: Uint8Array, start: number, end: number) {
  if (start < 0 || end <= start || end * 6 > bytes.length || !Number.isInteger(start) || !Number.isInteger(end)) return;
  let view = packedViews.get(bytes);
  if (!view) {
    // Bound reads by the checked byte range, including on resizable buffers.
    view = new DataView(bytes.buffer, bytes.byteOffset);
    packedViews.set(bytes, view);
  }
  return view;
}

// One decoder per span. Both signed reads stay inside the stereo frame.
export function stereoPeaks(bytes: Uint8Array, start: number, end: number) {
  const view = pcmView(bytes, start, end);
  if (view) return (frame: number) =>
    Math.max(Math.abs(view.getInt32(frame * 6, true) << 8 >> 8), Math.abs(view.getInt32(frame * 6 + 2, true) >> 8));
  return (frame: number) => Math.max(Math.abs(pcm24(bytes, frame * 6)), Math.abs(pcm24(bytes, frame * 6 + pcm24Bytes)));
}

// Float32 input scaled by a power of two leaves enough precision to
// round half steps toward +Infinity before the signed 24-bit clamp.
export function quantizePcm24(sample: number) {
  return Math.max(-pcm24Scale, Math.min(pcm24Scale - 1, Math.floor(sample * pcm24Scale + 0.5)));
}

// Fill only the requested region. Reject short tiles before writing any
// samples, just as Uint8Array.set would with a separately packed block.
export function writePcm24(packed: Uint8Array, offset: number, samples: Int32Array) {
  if (offset < 0 || offset + samples.length * pcm24Bytes > packed.length) throw new RangeError("Invalid PCM range");
  for (let i = 0; i < samples.length; i++, offset += pcm24Bytes) {
    const value = samples[i];
    packed[offset] = value;
    packed[offset + 1] = value >> 8;
    packed[offset + 2] = value >> 16;
  }
}

// Preserve 16-bit samples exactly in the upper two bytes.
export function packLegacyPcm(samples: Int16Array) {
  const packed = new Uint8Array(samples.length * pcm24Bytes);
  for (let i = 0, offset = 0; i < samples.length; i++, offset += pcm24Bytes) {
    packed[offset + 1] = samples[i];
    packed[offset + 2] = samples[i] >> 8;
  }
  return packed;
}
