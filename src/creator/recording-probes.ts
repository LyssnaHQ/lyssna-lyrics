import type { RecordingPass, ReplayPacket } from "./captured-replay";
import { pcm24, pcm24Bytes, pcm24Scale } from "./pcm24";
import { maxBlockGap, minimumShoulderMs, preferredBlockFrames, shoulderOffset, type GapRecovery } from "./recording-alignment";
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
    // Stored gaps may come from a different session. Both 64- and
    // 128-frame clients can verify a whole run with exact stereo checks.
    if (wide && (width > maxBlockGap(rate) || (j === i - 1 && width % preferredBlockFrames))) continue;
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
  patchStart: number; frames: number; rests?: number[]; openingGrid?: number;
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

// Search inside a proposed replacement, after alignment. Locate the exact
// frame next to the damage, requiring an uninterrupted stereo match with
// enough changing signal to rule out digital silence or a constant value.
export function stitchEdge(check: GapCheck, saved: Uint8Array, from: number, to: number,
  minimum: number, side: "left" | "right") {
  let cursor = from, run = from, signal = 0;
  let edge = side === "left" ? from : to;
  for (const packet of check.probes) {
    const start = Math.max(cursor, packet.startFrame), end = Math.min(to, endOf(packet));
    if (start >= end) continue;
    if (start !== cursor || packet.suspect) return 0;
    for (let i = start; i < end; i++) {
      const index = (i - packet.startFrame) * channels;
      const at = (i - from) * channels * pcm24Bytes;
      const left = packet.samples[index], right = packet.samples[index + 1];
      if (left !== pcm24(saved, at) || right !== pcm24(saved, at + pcm24Bytes)) {
        run = i + 1;
        signal = 0;
        continue;
      }
      if (signal < minimum && i > run && Math.max(Math.abs(left), Math.abs(right)) >= 512 &&
          (left !== pcm24(saved, at - channels * pcm24Bytes) || right !== pcm24(saved, at - pcm24Bytes))) signal++;
      if (signal < minimum) continue;
      if (side === "right") return to - run;
      edge = i + 1;
    }
    cursor = end;
  }
  return cursor === to && side === "left" ? edge - from : 0;
}

// A seek can disturb the beginning of a replay. Only consider a later
// shoulder at the offset found on the far side of the gap. Check the raw
// stereo samples in short windows before doing the full offset search.
export function stereoShoulder(check: GapCheck, saved: Uint8Array, from: number, to: number) {
  let cursor = from, signal = false;
  const energy = [0, 0], error = [0, 0];
  for (const packet of check.probes) {
    const start = Math.max(cursor, packet.startFrame), end = Math.min(to, endOf(packet));
    if (start >= end) continue;
    if (start !== cursor || packet.suspect) return false;
    for (let i = start; i < end; i++) {
      for (let channel = 0; channel < channels; channel++) {
        const a = packet.samples[(i - packet.startFrame) * channels + channel];
        const b = pcm24(saved, ((i - from) * channels + channel) * pcm24Bytes);
        energy[channel] += a * a + b * b;
        error[channel] += (a - b) ** 2;
        if ((i + 1 - from) % 256 === 0 || i + 1 === to) {
          if (error[channel] > 0.04 * energy[channel]) return false;
          if (energy[channel]) signal = true;
          energy[channel] = error[channel] = 0;
        }
      }
    }
    cursor = end;
  }
  return cursor === to && signal;
}

function disagreement(a: Int32Array, b: Int32Array) {
  if (a.length !== b.length) return { first: -1, last: -1, blocks: 0 };
  // Compare short blocks separately so a loud passage cannot hide a
  // disagreement over a quiet join.
  let signal = false;
  let first = -1, last = -1, blocks = 0;
  for (let start = 0; start < a.length; start += 64) {
    const end = Math.min(a.length, start + 64);
    let energy = 0, error = 0;
    for (let i = start; i < end; i++) {
      energy += a[i] * a[i] + b[i] * b[i];
      error += (a[i] - b[i]) ** 2;
    }
    if (error > 0.04 * energy) {
      last = start / channels * 8;
      if (!blocks) first = last;
      blocks++;
    }
    if (energy) signal = true;
  }
  if (!signal || blocks) return { first, last, blocks };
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
// Keep the last four observations. A bad replay between two good ones
// must not evict the first before the third can corroborate it.
export function compareEvidence(history: RepairEvidence[], key: string, pass: RecordingPass, check: GapCheck,
  first: number, last: number, patchStart: number, rests?: number[], openingGrid?: number) {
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
  let compared = 0, samePass = 0, differentRests = 0, differentBounds = 0;
  let closest: ReturnType<typeof disagreement>;
  for (const prior of history) {
    if (prior.key !== key || prior.start !== check.start || prior.end !== check.end) continue;
    if (prior.placement === pass.placement) { samePass++; continue; }
    if (rests?.length !== prior.rests?.length || rests?.some((frame, i) => frame !== prior.rests![i])) {
      differentRests++;
      continue;
    }
    // The earlier replay may cover one extra opening grid step. Only
    // discard whole eight-frame bins before the final replacement. All
    // bins in the replacement must still line up and pass comparison.
    const skip = patchStart - prior.patchStart;
    if (prior.frames - skip !== frames ||
        (skip && (!openingGrid || prior.openingGrid !== openingGrid || skip !== openingGrid || skip % 8))) {
      differentBounds++;
      continue;
    }
    const mismatch = disagreement(skip ? prior.samples.subarray(skip / 8 * channels) : prior.samples, samples);
    if (mismatch === undefined) {
      pass.report?.("recording-evidence-matched", {
        patchStart, frames, priorStart: prior.patchStart, priorFrames: prior.frames, skip,
        compared: compared + 1, history: history.length, samePass, differentRests, differentBounds,
      });
      for (let i = history.length - 1; i >= 0; i--) {
        const item = history[i];
        if (item.key === key && item.start === check.start && item.end === check.end) history.splice(i, 1);
      }
      return "confirmed";
    }
    compared++;
    if (!closest || mismatch.first > closest.first ||
        (mismatch.first === closest.first && mismatch.blocks < closest.blocks)) closest = mismatch;
  }
  pass.report?.("recording-gap-evidence", {
    patchStart, frames, compared, replayLeadFrames: first - check.probes[0].startFrame,
    history: history.length, samePass, differentRests, differentBounds,
    oldestEvicted: history.length === 4, restCount: (rests?.length ?? 0) / 2,
    firstDisagreeingBlockFrame: closest?.blocks ? patchStart + closest.first : undefined,
    lastDisagreeingBlockFrame: closest?.blocks ? patchStart + closest.last : undefined,
    disagreeingBlocks: closest?.blocks,
  });
  if (history.length === 4) history.shift();
  history.push({ key, start: check.start, end: check.end, placement: pass.placement, samples, frames, patchStart, rests, openingGrid });
  return compared ? "disagreed" : "first";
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
