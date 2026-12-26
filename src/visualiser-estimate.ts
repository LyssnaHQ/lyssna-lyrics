import type { AudioSegment, Host } from "./host";
import type { Lyrics } from "./lyssna/types";
import { preceding } from "./timeline";

type Analysis = Awaited<ReturnType<Host["analysis"]>>;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

// Reuse the bass rolloff while the display has the same number of bars.
let rolloff: Float64Array | undefined;

/** Spotify gives us pitch classes, not frequency bins. Shape a visual
 * approximation tied to song time so seeks replay the same motion. */
export function estimateBars(bars: Uint8Array, analysis: Analysis, segment: AudioSegment | undefined, time: number, cue?: number) {
  let level = 0.64;
  let attack = 0;
  if (segment) {
    const elapsed = time - segment.start;
    if (elapsed > segment.duration + 0.08) return bars.fill(0);
    const peak = segment.loudness_max;
    const peakAt = segment.loudness_max_time ?? segment.duration * 0.15;
    const edge = elapsed < peakAt ? segment.loudness_start : segment.loudness_end;
    const distance = elapsed < peakAt ? peakAt : segment.duration - peakAt;
    const db = peak + ((edge ?? peak - 6) - peak) * clamp(Math.abs(elapsed - peakAt) / Math.max(0.01, distance));
    level = clamp((db + 45) / 41);
    attack = Math.exp(-Math.abs(elapsed - peakAt) * 15);
  } else if (analysis?.segments?.length) return bars.fill(0);

  const beat = analysis?.beats?.length ? preceding(analysis.beats, time) : undefined;
  const pitches = segment?.pitches;
  const tempo = analysis?.track?.tempo;
  const interval = beat?.duration || (tempo && tempo > 0 ? 60 / tempo : 0.54);
  const phase = ((time - (beat?.start ?? 0)) / interval) % 1;
  const kick = Math.exp(-phase * 7);
  const offbeat = Math.exp(-Math.abs(phase - 0.5) * 15);
  const accent = cue === undefined ? 0 : Math.exp(-Math.max(0, time - cue) * 9);
  if (rolloff?.length !== bars.length) {
    rolloff = new Float64Array(bars.length);
    for (let i = 0; i < bars.length; i++) rolloff[i] = (1 - i / (bars.length - 1)) ** 3;
  }
  const emphasis = attack * 0.2 + accent * 0.14;
  for (let i = 0; i < bars.length; i++) {
    const x = i / (bars.length - 1);
    const bass = rolloff[i];
    const drift = Math.sin(time * 4.1 - i * 0.46);
    const shimmer = Math.sin(time * (7 + x * 6) + i * 2.4);
    let tone;
    if (pitches?.length) {
      const at = clamp(x + drift * 0.016) * (pitches.length - 1);
      const low = Math.floor(at);
      tone = pitches[low] + (pitches[Math.ceil(at)] - pitches[low]) * (at - low);
    } else tone = 0.38 + 0.19 * Math.sin(i * 0.32 + time * 1.8);
    const body = (0.19 + 0.58 * tone) * (0.89 + 0.17 * drift + 0.11 * shimmer);
    const pulse = kick * (0.09 + 0.44 * bass) + x * offbeat * 0.26 + emphasis * (1 - bass);
    bars[i] = Math.round(255 * clamp(level * (body + pulse)));
  }
  return bars;
}

export function lyricAccents(lyrics?: Lyrics) {
  if (!lyrics?.synced) return [];
  const cues: number[] = [];
  for (const line of lyrics.lines) {
    if (line.background) continue;
    if (line.words.length) {
      for (const word of line.words) cues.push(word.start_ms / 1000);
    } else cues.push(line.start_ms / 1000);
  }
  for (let i = 1; i < cues.length; i++) {
    if (!(cues[i - 1] <= cues[i])) return cues.sort((a, b) => a - b);
  }
  return cues;
}
