import type { RecordingPass, ReplayPacket } from "./captured-replay";
import { pcm24, pcm24Bytes, pcm24Scale } from "./pcm24";
import { captureBlockFrames, maxBlockGap, minimumShoulderMs, shoulderOffset, type GapRecovery } from "./recording-alignment";
import { mixRecordedMono, replayMono } from "./recording-pcm";
import { channels } from "./recording-tiles";
import type { Range } from "./recording-timeline";

export type GapCheck = {
  leftStart: number;
  leftBoundary: number;
  start: number;
  end: number;
  rightEnd: number;
  rightBoundary: number;
  islands?: Range[];
  waitFor?: number;
  closed?: boolean;
  nextGap?: number;
  probes: ReplayPacket[];
  next: GapCheck | null;
};

export const endOf = (packet: ReplayPacket) => packet.startFrame + packet.samples.length / channels;

export function pendingGaps(timeline: Range[], from: number, probe: number, radius: number, total: number, rate: number,
  recovery?: GapRecovery) {
  const minimum = Math.round(rate * minimumShoulderMs / 1000);
  const reach = recovery ? Math.round(rate * recovery.reachMs / 1000) : 9 * probe;
  let next: GapCheck | null = null;
  for (let i = timeline.length - 1; i > 0; i--) {
    const right = timeline[i];
    if (from >= right.start + radius + probe) break;
    const short = right.end - right.start < probe;
    if (short && (i !== timeline.length - 1 || right.end < total - radius ||
        right.end - right.start < minimum)) continue;
    // A single probe cannot verify both edges of a short saved island.
    // Wider recovery groups such an island with its neighboring gaps and
    // checks the outer shoulders. Ordinary planning keeps its old bounds.
    const islandSpan = recovery && !short ? 2 * probe + minimum : probe;
    let j = i - 1;
    while (j && timeline[j].end - timeline[j].start < islandSpan) j--;
    if (short && j !== i - 1) continue;
    let left = timeline[j];
    let width = right.start - left.end;
    if (recovery && j !== i - 1 && width > radius) {
      // Do not merge gaps into a region wider than the ordinary search
      // window. Keep the old boundaries for this pair instead.
      j = i - 1;
      while (j && timeline[j].end - timeline[j].start < probe) j--;
      left = timeline[j];
      width = right.start - left.end;
    }
    const wide = width > radius;
    if (wide && (width > maxBlockGap(rate) || (j === i - 1 && width % captureBlockFrames))) continue;
    // A gap in the opening can have only a few milliseconds on the
    // left. Require a clean song start and a full right shoulder.
    if (left.end - left.start < probe &&
        (short || i !== 1 || left.start !== 0 || left.end < minimum)) continue;
    // Wide gaps use exact stereo verification only. No need to hold
    // alternative alignment windows for those.
    const span = recovery ? reach : wide ? probe : 9 * probe;
    next = {
      leftStart: Math.max(left.start, left.end - span), leftBoundary: left.start,
      rightEnd: Math.min(right.end, right.start + span), rightBoundary: right.end,
      start: left.end, end: right.start, nextGap: timeline[i + 1] ? right.end : undefined,
      probes: [], next, islands: j === i - 1 ? undefined : timeline.slice(j + 1, i),
    };
    // The outer check owns every gap it spans. Planning the inner gap
    // again would cap its replay at the island and trim the shared packet
    // before the outer check could collect the far shoulder.
    i = j + 1;
  }
  return next;
}

export function collectProbes(check: GapCheck, incoming: ReplayPacket[], radius: number) {
  const boundary = check.nextGap ?? Infinity;
  for (const packet of incoming) {
    if (check.closed) break;
    if (packet.startFrame >= Math.min(check.rightEnd + radius, boundary)) break;
    if (endOf(packet) <= check.leftStart - radius) continue;
    const last = check.probes.at(-1);
    if (last && endOf(last) !== packet.startFrame) {
      if (endOf(last) >= check.end + radius) {
        check.closed = true;
        break;
      }
      check.probes.length = 0;
    }
    const samples = endOf(packet) <= boundary ? packet.samples :
      packet.samples.subarray(0, (boundary - packet.startFrame) * channels);
    check.probes.push({ ...packet, samples });
  }
}

// A group of rests and short islands can exceed the normal correlation
// window. Walk the packets and saved ranges once, requiring exact edges.
export function exactRests(check: GapCheck) {
  const { islands } = check;
  let left = check.start;
  let index = 0;
  let rests: ReplayPacket[] | undefined;
  for (const packet of check.probes) {
    if (packet.startFrame >= check.end) break;
    if (!packet.suspect || packet.startFrame < left) continue;
    while (islands && index < islands.length && islands[index].end <= packet.startFrame)
      left = islands[index++].end;
    if (packet.startFrame === left && endOf(packet) === (islands?.[index]?.start ?? check.end) &&
        !packet.samples.some(value => value !== 0)) (rests ??= []).push(packet);
  }
  return rests;
}

export type RepairEvidence = {
  key: string; start: number; end: number; placement: RecordingPass["placement"]; samples: Int32Array;
  frames: number; rests?: number[];
};

// Keep identical saved audio, including silence, in place.
export function agrees(check: GapCheck, saved: Uint8Array, from: number, to: number) {
  let cursor = from;
  for (const packet of check.probes) {
    const start = Math.max(cursor, packet.startFrame), end = Math.min(to, endOf(packet));
    if (start >= end) continue;
    if (start !== cursor) return false;
    for (let i = start; i < end; i++) {
      const index = (i - packet.startFrame) * channels;
      const offset = (i - from) * channels * pcm24Bytes;
      if (packet.samples[index] !== pcm24(saved, offset) || packet.samples[index + 1] !== pcm24(saved, offset + pcm24Bytes)) return false;
    }
    cursor = end;
  }
  return cursor === to;
}

function sameTake(a: Int32Array, b: Int32Array) {
  if (a.length !== b.length) return false;
  // Compare short blocks separately so a loud passage cannot hide a
  // disagreement over a quiet join.
  let signal = false;
  for (let start = 0; start < a.length; start += 64) {
    const end = Math.min(a.length, start + 64);
    let energy = 0, error = 0;
    for (let i = start; i < end; i++) {
      energy += a[i] * a[i] + b[i] * b[i];
      error += (a[i] - b[i]) ** 2;
    }
    if (error > 0.04 * energy) return false;
    if (energy) signal = true;
  }
  return signal;
}

// An ordinary second take can verify a rest with the exact same
// boundaries. If the mute covered other audio too, remember the rest
// offsets and compare the entire patch on a second independent replay.
export function replayRests(check: GapCheck, start: number, end: number, probe: number) {
  let markers: number[] | undefined;
  for (const packet of check.probes) {
    if (packet.suspect && endOf(packet) > start - probe && packet.startFrame < end + probe)
      (markers ??= []).push(packet.startFrame - start, endOf(packet) - start);
  }
  return markers;
}

// A match farther into the saved take may bypass a damaged edge. Require
// two independently placed replays before replacing conflicting samples.
// Keep eight-frame stereo sums for at most four pending joins per session.
export function confirmed(history: RepairEvidence[], key: string, pass: RecordingPass, check: GapCheck,
  first: number, last: number, rests?: number[]) {
  const samples = new Int32Array(Math.ceil((last - first) / 8) * channels);
  for (const packet of check.probes) {
    const start = Math.max(first, packet.startFrame), end = Math.min(last, endOf(packet));
    for (let i = start; i < end; i++) {
      const index = (i - packet.startFrame) * channels;
      const at = ((i - first) >> 3) * channels;
      samples[at] += packet.samples[index];
      samples[at + 1] += packet.samples[index + 1];
    }
  }
  const frames = last - first;
  const previous = history.findIndex(item => item.key === key && item.start === check.start &&
    item.end === check.end && item.frames === frames);
  if (previous >= 0) {
    const [prior] = history.splice(previous, 1);
    if (prior.placement !== pass.placement && rests?.length === prior.rests?.length &&
        (!rests || rests.every((frame, i) => frame === prior.rests![i])) && sameTake(prior.samples, samples)) return true;
  }
  if (history.length === 4) history.shift();
  history.push({ key, start: check.start, end: check.end, placement: pass.placement, samples, frames, rests });
  return false;
}

// Decode one saved window at a time. Most joins match the nearest
// 70 ms and need neither extra windows nor a second channel mix.
export function shoulderMatcher(check: GapCheck, probe: number, radius: number, rate: number) {
  const first = check.probes[0].startFrame;
  const window = new Float32Array(probe);
  const reference = new Float32Array(endOf(check.probes.at(-1)!) - first);
  for (const packet of check.probes)
    replayMono(packet.samples, packet.samples.length / channels, reference, packet.startFrame - first);
  // Opposite stereo channels can cancel to silence in the mono mix.
  // Use their difference only for a quiet mix with real channel energy.
  let difference: Float32Array | undefined;
  return (bytes: Uint8Array, offset: number, position: number) => {
    mixRecordedMono(bytes, offset, offset + probe, window, -offset);
    const direct = shoulderOffset(window, reference, position, radius, rate);
    if (direct !== undefined) return direct;
    let audible = false;
    for (let i = 0; i < probe; i++) {
      if (Math.abs(window[i]) > 0.0001) return;
      if (!audible && Math.abs(pcm24(bytes, (offset + i) * 6)) >= 4096) audible = true;
    }
    if (!audible) return;
    if (!difference) {
      difference = new Float32Array(reference.length);
      for (const packet of check.probes) {
        const values = packet.samples;
        for (let i = 0, at = packet.startFrame - first; i < values.length; i += 2)
          difference[at++] = (values[i] - values[i + 1]) / (2 * pcm24Scale);
      }
    }
    for (let i = 0; i < probe; i++) {
      const at = (offset + i) * 6;
      window[i] = (pcm24(bytes, at) - pcm24(bytes, at + 3)) / (2 * pcm24Scale);
    }
    return shoulderOffset(window, difference, position, radius, rate);
  };
}
