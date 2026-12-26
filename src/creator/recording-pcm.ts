import { pcm24, pcm24Scale, quantizePcm24 } from "./pcm24";

// Report clipping from the input, before the integer conversion clamps it.
export function encodeCapture(input: Float32Array) {
  const samples = new Int32Array(input.length);
  let clipped = false;
  for (let i = 0; i < input.length; i++) {
    const value = input[i];
    if (Math.abs(value) > 1) clipped = true;
    samples[i] = quantizePcm24(value);
  }
  return { samples, clipped };
}

export function firstAudibleSample(samples: Int32Array) {
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= 512) return i;
  }
  return -1;
}

// Legacy tiles hold signed 16-bit samples. Current tiles pack each stereo
// frame into six bytes. Select the decoder once per contiguous range.
type Samples = Int16Array | Uint8Array;

export function recordedFrames(samples: Samples) {
  return Math.floor(samples.length / (samples instanceof Int16Array ? 2 : 6));
}

export function mixRecordedMono(samples: Samples, start: number, end: number, output: Float32Array, offset = 0) {
  if (samples instanceof Int16Array) {
    for (let i = start; i < end; i++) {
      output[offset + i] = (samples[i * 2] + samples[i * 2 + 1]) / (2 * 32_768);
    }
  } else {
    for (let i = start; i < end; i++) {
      output[offset + i] = (pcm24(samples, i * 6) + pcm24(samples, i * 6 + 3)) / (2 * pcm24Scale);
    }
  }
}

export function copyRecordedStereo(samples: Samples, start: number, end: number, left: Float32Array, right: Float32Array, offset: number) {
  if (samples instanceof Int16Array) {
    for (let i = start; i < end; i++) {
      left[offset + i] = samples[i * 2] / 32_768;
      right[offset + i] = samples[i * 2 + 1] / 32_768;
    }
  } else {
    for (let i = start; i < end; i++) {
      left[offset + i] = pcm24(samples, i * 6) / pcm24Scale;
      right[offset + i] = pcm24(samples, i * 6 + 3) / pcm24Scale;
    }
  }
}

export function recordedPeak(samples: Samples, start: number, end: number) {
  let peak = 0;
  if (samples instanceof Int16Array) {
    for (let i = start * 2; i < end * 2; i++) peak = Math.max(peak, Math.abs(samples[i]));
    return peak / 32_768;
  }
  for (let i = start * 6; i < end * 6; i += 3) peak = Math.max(peak, Math.abs(pcm24(samples, i)));
  return peak / pcm24Scale;
}
