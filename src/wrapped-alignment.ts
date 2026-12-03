import { createSpectrumAnalyser, spectrumFrequency } from "./creator/spectrum-analysis";
import type { AudioSegment, Host } from "./host";

const secondsPerFrame = .1;
const pitchCount = 12;
export const wrappedSpectrumBands = 24;
export const wrappedSpectrumFrameMs = secondsPerFrame * 1000;
const trimFrames = 5;
const previewLimit = 3 * 1024 * 1024;
const nextTurn = () => new Promise<void>(resolve => window.setTimeout(resolve, 0));

function trackFeatures(segments: AudioSegment[], duration: number) {
  const frames = Math.ceil(duration / secondsPerFrame);
  const pitches = new Float32Array(frames * pitchCount);
  const loudness = new Float32Array(frames);
  let index = 0;
  for (let frame = 0; frame < frames; frame++) {
    const time = (frame + .5) * secondsPerFrame;
    while (index + 1 < segments.length && segments[index + 1].start <= time) index++;
    const segment = segments[index];
    const elapsed = time - segment.start;
    const peak = segment.loudness_max;
    const peakAt = segment.loudness_max_time ?? segment.duration / 2;
    const start = segment.loudness_start ?? peak;
    const end = segment.loudness_end ?? segments[index + 1]?.loudness_start ?? peak;
    const level = elapsed < peakAt ? start + (peak - start) * elapsed / peakAt
      : peak + (end - peak) * Math.min(1, (elapsed - peakAt) / Math.max(.001, segment.duration - peakAt));
    loudness[frame] = elapsed >= 0 && elapsed <= segment.duration && Number.isFinite(level) ? level : -65;
    if (segment.start <= time && time < segment.start + segment.duration && segment.pitches?.length === pitchCount) {
      pitches.set(segment.pitches, frame * pitchCount);
    }
  }
  return { pitches, loudness };
}

async function clipFeatures(clip: AudioBuffer, signal: AbortSignal) {
  const allFrames = Math.min(Math.floor(clip.duration / secondsPerFrame), 300);
  const frames = Math.max(0, allFrames - 2 * trimFrames);
  const pitches = new Float32Array(frames * pitchCount);
  const loudness = new Float32Array(frames);
  const bars = new Uint8Array(allFrames * wrappedSpectrumBands);
  const left = clip.getChannelData(0);
  const right = clip.numberOfChannels > 1 ? clip.getChannelData(1) : left;
  const rows = 384;
  const spectrum = new Float32Array(rows);
  const scan = createSpectrumAnalyser(clip.sampleRate, rows);
  const samplesPerFrame = secondsPerFrame * clip.sampleRate;
  const bandPeaks = new Float32Array(wrappedSpectrumBands);
  const notes = Array.from({ length: rows }, (_, row) => {
    const hz = spectrumFrequency(1 - (row + .5) / rows);
    const note = Math.round(69 + 12 * Math.log2(hz / 440));
    const band = Math.floor(Math.log(hz / 55) / Math.log(5000 / 55) * wrappedSpectrumBands);
    return { pitch: (note + 120) % pitchCount, weight: hz >= 80 && hz <= 4000 ? 1 / Math.sqrt(hz) : 0, band };
  });
  for (let frame = 0; frame < allFrames; frame++) {
    const start = Math.floor(frame * samplesPerFrame);
    const end = Math.floor((frame + 1) * samplesPerFrame);
    const alignedFrame = frame - trimFrames;
    const inMatch = alignedFrame >= 0 && alignedFrame < frames;
    const at = alignedFrame * pitchCount;
    bandPeaks.fill(0);
    scan(left, right, Math.round((start + end) / 2), spectrum);
    for (let row = 1; row < rows - 1; row++) {
      const { pitch, weight, band } = notes[row];
      if (band >= 0 && band < wrappedSpectrumBands) bandPeaks[band] = Math.max(bandPeaks[band], spectrum[row]);
      if (inMatch && spectrum[row] > spectrum[row - 1] && spectrum[row] >= spectrum[row + 1]) {
        pitches[at + pitch] += spectrum[row] * weight;
      }
    }
    for (let band = 0; band < wrappedSpectrumBands; band++) {
      const rms = bandPeaks[band];
      const level = Math.max(0, Math.min(1, (20 * Math.log10(Math.max(1e-6, rms)) + 66) / 46));
      bars[frame * wrappedSpectrumBands + band] = Math.round(255 * level);
    }
    if (inMatch) {
      let power = 0;
      for (let i = start; i < end; i++) power += (left[i] ** 2 + right[i] ** 2) / 2;
      loudness[alignedFrame] = 10 * Math.log10(1e-7 + power / (end - start));
      const peak = Math.max(...pitches.subarray(at, at + pitchCount));
      if (peak > .00001) {
        for (let pitch = 0; pitch < pitchCount; pitch++) pitches[at + pitch] = (pitches[at + pitch] / peak) ** .65;
      }
    }
    if (frame % 8 === 7) {
      await nextTurn();
      if (signal.aborted) break;
    }
  }
  return { pitches, loudness, bars };
}

async function scoreMatches(track: Float32Array, clip: Float32Array, width: number, signal: AbortSignal) {
  const frames = clip.length / width;
  if (frames < 50 || track.length < clip.length) return;
  const means = new Float64Array(width);
  // Compare how each band changes through the clip, independent of its baseline.
  for (let i = 0; i < clip.length; i++) means[i % width] += clip[i] / frames;
  const centred = clip.map((value, i) => value - means[i % width]);
  const clipPower = centred.reduce((total, value) => total + value ** 2, 0);
  if (clipPower < frames * .05) return;
  const sums = new Float64Array(track.length + width);
  const powers = new Float64Array(track.length + width);
  for (let i = 0; i < track.length; i++) {
    sums[i + width] = sums[i] + track[i];
    powers[i + width] = powers[i] + track[i] ** 2;
  }
  const scores = new Float32Array((track.length - clip.length) / width + 1);
  for (let start = trimFrames; start < scores.length; start++) {
    const at = start * width;
    let variance = 0, dot = 0;
    for (let band = 0; band < width; band++) {
      const from = at + band;
      const to = from + clip.length;
      const sum = sums[to] - sums[from];
      variance += powers[to] - powers[from] - sum * sum / frames;
    }
    for (let i = 0; i < clip.length; i++) dot += track[at + i] * centred[i];
    if (variance > 0) scores[start] = dot / Math.sqrt(variance * clipPower);
    if (start % 128 === 127) {
      await nextTurn();
      if (signal.aborted) return;
    }
  }
  return scores;
}

function bestMatch(scores: Float32Array) {
  let best = trimFrames;
  for (let i = trimFrames + 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  let alternative = 0;
  for (let start = 0; start < scores.length; start++) {
    if (Math.abs(start - best) > 6) alternative = Math.max(alternative, scores[start]);
  }
  return { frame: best, score: scores[best], margin: scores[best] - alternative };
}

function findClipStart(pitchScores: Float32Array, volumeScores?: Float32Array) {
  const pitch = bestMatch(pitchScores);
  if (!volumeScores) return pitch.score >= .33 && pitch.margin >= .09 ? pitch.frame : undefined;

  const volume = bestMatch(volumeScores);
  const agree = Math.abs(volume.frame - pitch.frame) <= 2 && volume.score >= .23;
  if (pitch.score >= .33 && pitch.margin >= (agree ? .04 : .09)) return pitch.frame;

  // Compare both signals at each candidate. Another chorus can have a higher
  // loudness score without matching the pitches at that position.
  const nearVolume = volumeScores.map((score, i) =>
    Math.max(score, volumeScores[i - 1] ?? 0, volumeScores[i + 1] ?? 0));
  const shared = bestMatch(pitchScores.map((score, i) => .62 * score + .38 * nearVolume[i]));
  const pitchAtMatch = pitchScores[shared.frame];
  const volumeAtMatch = nearVolume[shared.frame];
  if (pitchAtMatch >= .34 && volumeAtMatch >= .17 && shared.margin >= .05) return shared.frame;
  if (pitchAtMatch >= .31 && volumeAtMatch >= .48 && shared.margin >= .03 &&
      Math.abs(shared.frame - volume.frame) <= 2) return shared.frame;
}

async function confirmClipStart(
  clip: AudioBuffer, segments: AudioSegment[], duration: number, pitchScores: Float32Array, signal: AbortSignal,
) {
  const pitch = bestMatch(pitchScores);
  if (pitch.score < .32 || pitch.margin < .045 || signal.aborted) return;

  const step = .025;
  const edge = 30;
  const count = Math.floor(Math.min(30, clip.duration) / step) - 2 * edge;
  if (count < 50) return;
  const bars = new Float32Array(80);
  const previous = new Float32Array(bars.length);
  const flux = new Float32Array(count);
  const left = clip.getChannelData(0);
  const right = clip.numberOfChannels > 1 ? clip.getChannelData(1) : left;
  const scan = createSpectrumAnalyser(clip.sampleRate, bars.length);
  for (let frame = 0; frame < count; frame++) {
    scan(left, right, Math.round((frame + edge) * step * clip.sampleRate), bars);
    for (let band = 4; band < 74; band++) {
      const level = Math.log1p(2000 * bars[band]);
      if (frame > 0) flux[frame] += Math.max(0, level - previous[band]);
      previous[band] = level;
    }
    if (frame % 24 === 23) {
      await nextTurn();
      if (signal.aborted) return;
    }
  }

  // Spotify's segment boundaries often follow changes in the spectrum.
  // Compare those events against the changes in the decoded preview.
  const markers = new Float32Array(Math.ceil(duration / step) + 1);
  for (const segment of segments) {
    const center = Math.round(segment.start / step);
    for (let delta = -2; delta <= 2; delta++) {
      const frame = center + delta;
      if (frame >= 0 && frame < markers.length) markers[frame] = Math.max(markers[frame], 1 - Math.abs(delta) * .28);
    }
  }
  const scores = await scoreMatches(markers, flux, 1, signal);
  if (!scores || signal.aborted) return;
  const end = scores.length - edge;
  if (end <= edge) return;
  let best = edge;
  for (let frame = edge + 1; frame < end; frame++) if (scores[frame] > scores[best]) best = frame;
  let alternative = 0;
  for (let frame = edge; frame < end; frame++) {
    if (Math.abs(frame - best) > 24) alternative = Math.max(alternative, scores[frame]);
  }
  const seconds = (best - edge) * step;
  const pitchSeconds = (pitch.frame - trimFrames) * secondsPerFrame;
  if (scores[best] >= .4 && scores[best] - alternative >= .08 && Math.abs(seconds - pitchSeconds) <= .2) {
    return Math.round(seconds * 1000);
  }
}

export async function analyzeWrappedClip(host: Host, trackId: string, preview: string, signal: AbortSignal, cueMs?: number):
  Promise<{ bars?: Uint8Array; offsetMs?: number; durationMs?: number } | undefined> {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(7000)]);
  const pending = cueMs === undefined ? host.analysis(trackId) : undefined;
  const response = await fetch(preview, { credentials: "omit", redirect: "error", signal: timeout });
  if (timeout.aborted || !response.ok) return;
  const size = Number(response.headers.get("Content-Length"));
  if (size > previewLimit) return;
  const data = await response.arrayBuffer();
  if (data.byteLength > previewLimit || timeout.aborted) return;
  const clip = await new OfflineAudioContext(1, 1, 11_025).decodeAudioData(data);
  if (timeout.aborted) return;
  const sample = await clipFeatures(clip, timeout);
  if (timeout.aborted) return;
  const result = { bars: sample.bars, offsetMs: cueMs, durationMs: undefined as number | undefined };
  if (!pending) return result;
  const analysis = await new Promise<Awaited<typeof pending>>(resolve => {
    const expired = () => resolve(null);
    if (timeout.aborted) return expired();
    timeout.addEventListener("abort", expired, { once: true });
    void pending.then(resolve, expired).finally(() => timeout.removeEventListener("abort", expired));
  });
  const segments = analysis?.segments;
  const duration = analysis?.track?.duration ?? 0;
  if (timeout.aborted || !segments?.length || !(duration > 0 && duration <= 1800)) return result;
  result.durationMs = Math.round(duration * 1000);
  const track = trackFeatures(segments, duration);
  const pitchScores = await scoreMatches(track.pitches, sample.pitches, pitchCount, timeout);
  if (!pitchScores || timeout.aborted) return result;
  const volumeScores = await scoreMatches(track.loudness, sample.loudness, 1, timeout);
  const frame = findClipStart(pitchScores, volumeScores);
  if (timeout.aborted) return result;
  const offsetMs = frame === undefined
    ? await confirmClipStart(clip, segments, duration, pitchScores, timeout)
    : Math.round((frame - trimFrames) * secondsPerFrame * 1000);
  return { ...result, offsetMs };
}
