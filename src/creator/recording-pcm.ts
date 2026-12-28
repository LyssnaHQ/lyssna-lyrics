import type { ReplayPacket } from "./captured-replay";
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

const channels = 2;

// PCM always stores integers. Comparing the fractional part keeps Math.round's
// tie behavior even for values just below 0.5, where adding 0.5 can round up.
function roundSample(value: number) {
  const base = Math.floor(value);
  return base + Number(value - base >= 0.5);
}

export function resampleReplay(packet: ReplayPacket, sampleRate: number): ReplayPacket {
  if (sampleRate === packet.sampleRate) return packet;
  const ratio = sampleRate / packet.sampleRate;
  const input = packet.samples;
  const frames = input.length / channels;
  const startFrame = Math.round(packet.startFrame * ratio);
  const endFrame = Math.round((packet.startFrame + frames) * ratio);
  const samples = new Int32Array((endFrame - startFrame) * channels);
  for (let index = 0; index < endFrame - startFrame; index++) {
    let source = (startFrame + index) / ratio - packet.startFrame;
    if (source < 0) source = 0;
    else if (source >= frames - 1) source = frames - 1;
    // Frame offsets are nonnegative and local to this short capture packet.
    const first = source | 0;
    const fraction = source - first;
    const from = first * channels;
    if (!fraction) {
      samples[index * channels] = input[from];
      samples[index * channels + 1] = input[from + 1];
      continue;
    }
    const to = from + channels;
    const left = input[from];
    const right = input[from + 1];
    samples[index * channels] = roundSample(left + (input[to] - left) * fraction);
    samples[index * channels + 1] = roundSample(right + (input[to + 1] - right) * fraction);
  }
  return { ...packet, sampleRate, startFrame, samples };
}

export function replayMono(samples: Int32Array, frames: number, mono = new Float32Array(frames), offset = 0) {
  for (let frame = 0; frame < frames; frame++) {
    mono[offset + frame] = (samples[frame * channels] + samples[frame * channels + 1]) / (2 * pcm24Scale);
  }
  return mono;
}

// Legacy tiles hold signed 16-bit samples. Current tiles pack each stereo
// frame into six bytes. Select the decoder once per contiguous range.
type Samples = Int16Array | Uint8Array;

export function recordedFrames(samples: Samples) {
  return Math.floor(samples.length / (samples instanceof Int16Array ? 2 : 6));
}

const packedViews = new WeakMap<Uint8Array, DataView>();

// Waveform bins and gaps can split a tile into many ranges. Reuse the view
// without retaining the samples. Fall back to the byte decoder for truncated
// tiles, where out-of-bounds bytes have always behaved like zeros.
function pcmView(bytes: Uint8Array, start: number, end: number) {
  if (start < 0 || end <= start || end * 6 > bytes.length || !Number.isInteger(start) || !Number.isInteger(end)) return;
  let view = packedViews.get(bytes);
  if (!view) {
    // Bound reads by the checked byte range, including on resizable buffers.
    view = new DataView(bytes.buffer, bytes.byteOffset);
    packedViews.set(bytes, view);
  }
  return view;
}

// Each packed stereo frame occupies six bytes. Overlapping 32-bit reads
// stay inside the frame. Align both signed samples to the high 24 bits.
const pcm32Scale = pcm24Scale * 256;

export function mixRecordedMono(samples: Samples, start: number, end: number, output: Float32Array, offset = 0) {
  if (samples instanceof Int16Array) {
    for (let i = start; i < end; i++) {
      output[offset + i] = (samples[i * 2] + samples[i * 2 + 1]) / (2 * 32_768);
    }
    return;
  }
  const view = pcmView(samples, start, end);
  if (view) {
    // Sign-extend both channels before adding. Use the smaller 24-bit
    // values here so the sum always fits a signed 32-bit integer.
    for (let at = start * 6, i = start + offset; at < end * 6; at += 6, i++) {
      const left = view.getInt32(at, true) << 8 >> 8;
      const right = view.getInt32(at + 2, true) >> 8;
      output[i] = (left + right) / (2 * pcm24Scale);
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
    return;
  }
  const view = pcmView(samples, start, end);
  if (view) {
    const scale = 1 / pcm32Scale;
    for (let i = start; i < end; i++) {
      left[offset + i] = (view.getInt32(i * 6, true) << 8) * scale;
      right[offset + i] = (view.getInt32(i * 6 + 2, true) & ~255) * scale;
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
  const view = pcmView(samples, start, end);
  if (view) {
    for (let i = start * 6; i < end * 6; i += 6) {
      peak = Math.max(peak, Math.abs(view.getInt32(i, true) << 8), Math.abs(view.getInt32(i + 2, true) & ~255));
    }
    return peak / pcm32Scale;
  }
  for (let i = start * 6; i < end * 6; i += 3) peak = Math.max(peak, Math.abs(pcm24(samples, i)));
  return peak / pcm24Scale;
}
