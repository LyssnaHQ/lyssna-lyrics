import type { RecordingPass, ReplayPacket } from "./captured-replay";
import { pcm24, pcm24Bytes, stereoPeaks, writePcm24 } from "./pcm24";
import { mergeRanges, unrecordedRanges, type Range, type TileTiming } from "./recording-timeline";

export const channels = 2;
const stitchMs = 8;

type TileWrite = { offset: number; samples: Int32Array; pass: RecordingPass; confirmed?: boolean };

export function splitTileWrites(packets: ReplayPacket[], framesPerTile: number) {
  const changes = new Map<number, TileWrite[]>();
  for (const { startFrame, samples, duration, pass, suspect, confirmed } of packets) {
    if (suspect) continue;
    const end = Math.min(startFrame + samples.length / channels, Math.ceil(duration * framesPerTile / 1000));
    for (let frame = Math.max(startFrame, 0); frame < end;) {
      const index = Math.floor(frame / framesPerTile);
      const offset = frame - index * framesPerTile;
      const next = Math.min(end, (index + 1) * framesPerTile);
      const part = samples.subarray((frame - startFrame) * channels, (next - startFrame) * channels);
      const write = { offset, samples: part, pass, confirmed };
      const existing = changes.get(index);
      if (existing) existing.push(write);
      else changes.set(index, [write]);
      frame = next;
    }
  }
  return changes;
}

export function joinTileWrites(writes: TileWrite[]) {
  if (writes.length < 2) return writes;
  const joined: TileWrite[] = [];
  for (let first = 0; first < writes.length;) {
    const write = writes[first];
    let length = write.samples.length;
    let last = first + 1;
    // An ordinary packet beside a verified insert may still conflict.
    // Keep its overlap and 8 ms guard outside the confirmed boundaries.
    while (last < writes.length && writes[last].pass === write.pass &&
      !!writes[last].confirmed === !!write.confirmed &&
      writes[last].offset === write.offset + length / channels) {
      length += writes[last].samples.length;
      last++;
    }
    if (last === first + 1) joined.push(write);
    else {
      const samples = new Int32Array(length);
      let offset = 0;
      for (let index = first; index < last; index++) {
        samples.set(writes[index].samples, offset);
        offset += writes[index].samples.length;
      }
      joined.push({ ...write, samples });
    }
    first = last;
  }
  return joined;
}

function compareOverlap(packed: Uint8Array, write: TileWrite, start: number, end: number, forBlend = false) {
  const first = start * channels;
  const last = end * channels;
  const offset = write.offset * channels;
  let error = 0;
  let savedEnergy = 0, incomingEnergy = 0;
  for (let index = first; index < last; index++) {
    const saved = pcm24(packed, index * pcm24Bytes);
    const incoming = write.samples[index - offset];
    error += (saved - incoming) ** 2;
    savedEnergy += saved ** 2;
    incomingEnergy += incoming ** 2;
  }
  // Equal samples confirm a repair but need no crossfade.
  if (forBlend && error === 0) return;
  const floor = (last - first) * 4096 ** 2;
  const energy = savedEnergy + incomingEnergy;
  if (energy > floor && error <= 0.1 * energy) return "match";
  // Silence and fades don't give us enough evidence to reject a join.
  if (Math.min(savedEnergy, incomingEnergy) > floor && error > 0.5 * energy) return "conflict";
}

function blendOverlap(packed: Uint8Array, write: TileWrite, start: number, end: number, towardIncoming: boolean) {
  if (compareOverlap(packed, write, start, end, true) !== "match") return;
  const offset = write.offset * channels;
  for (let frame = start; frame < end; frame++) {
    const progress = (frame - start + 1) / (end - start + 1);
    const weight = (1 - Math.cos(Math.PI * (towardIncoming ? progress : 1 - progress))) / 2;
    for (let channel = 0; channel < channels; channel++) {
      const index = frame * channels + channel;
      const at = index * pcm24Bytes;
      const saved = pcm24(packed, at);
      const value = Math.round(saved + (write.samples[index - offset] - saved) * weight);
      packed[at] = value;
      packed[at + 1] = value >> 8;
      packed[at + 2] = value >> 16;
    }
  }
}

function repairableSilence(packed: Uint8Array, write: TileWrite, ranges: Range[], sampleRate: number) {
  if ((write.pass.placement?.correlation ?? 0) < 0.93) return [];
  const minimumFrames = Math.max(1, Math.round(sampleRate * 0.025));
  const shoulder = Math.round(sampleRate * stitchMs / 1000);
  const writeEnd = write.offset + write.samples.length / channels;
  const repairs: Range[] = [];
  for (const range of ranges) {
    const first = Math.max(range.start, write.offset);
    const last = Math.min(range.end, writeEnd);
    // A repair needs an entire shoulder on at least one side.
    if (last - first < minimumFrames + shoulder) continue;
    const peakAt = stereoPeaks(packed, first, last);
    // A quiet run must include at least one probe. Expand around hits
    // only, stopping at the previous loud frame or the preceding probe.
    for (let probe = first + minimumFrames - 1; probe < last; probe += minimumFrames) {
      if (peakAt(probe) >= 512) continue;
      let start = probe, end = probe + 1;
      while (start > probe + 1 - minimumFrames && peakAt(start - 1) < 512) start--;
      while (end < last && peakAt(end) < 512) end++;
      // The first loud frame also bounds the next search.
      probe = end;
      const length = end - start;
      if (length < minimumFrames || end > last) continue;
      if (start - shoulder < first && end + shoulder > last) continue;
      const required = length * 0.3;
      let audible = 0;
      for (let frame = start; frame < end; frame++) {
        const sample = (frame - write.offset) * channels;
        if (Math.abs(write.samples[sample]) > 4096 || Math.abs(write.samples[sample + 1]) > 4096) {
          if (++audible >= required) break;
        }
      }
      if (audible >= required && (
        (start - shoulder >= first && compareOverlap(packed, write, start - shoulder, start) === "match") ||
        (end + shoulder <= last && compareOverlap(packed, write, end, end + shoulder) === "match")
      )) repairs.push({ start, end });
    }
  }
  return repairs;
}

export function writeRecordingTile(packed: Uint8Array, tile: TileTiming, write: TileWrite, sampleRate: number) {
  const { offset, samples } = write;
  const end = offset + samples.length / channels;
  // Normal playback appends to sorted, disjoint ranges. Only revisits
  // need to inspect old samples for dropouts or conflicting takes.
  const { ranges } = tile;
  const tail = ranges.at(-1);
  if (!tail || offset >= tail.end) {
    if (end <= offset) return false;
    writePcm24(packed, offset * channels * pcm24Bytes, samples);
    if (tail?.end === offset) tail.end = end;
    else ranges.push({ start: offset, end });
    return true;
  }

  const fadeFrames = Math.round(sampleRate * stitchMs / 1000);
  const minimumOverlap = Math.ceil(fadeFrames / 2);
  // A hard cut between conflicting takes can repeat or skip audio. Leave
  // a small gap for an independent pass to verify both sides before sealing.
  let at = 0;
  const gaps = unrecordedRanges(ranges, offset, end).filter(gap => {
    // Gaps and saved ranges are sorted. Only the immediate neighbors can overlap.
    while (at < ranges.length && ranges[at].end <= gap.start) at++;
    const left = Math.max(offset, at ? ranges[at - 1].start : gap.start, gap.start - fadeFrames);
    const right = Math.min(end, ranges[at]?.end ?? gap.end, gap.end + fadeFrames);
    const leftConflict = gap.start - left >= minimumOverlap && compareOverlap(packed, write, left, gap.start) === "conflict";
    const rightConflict = right - gap.end >= minimumOverlap && compareOverlap(packed, write, gap.end, right) === "conflict";
    if (leftConflict || rightConflict) write.pass.report?.("recording-join-conflict", {
      startMs: tile.index * 1000 + gap.start * 1000 / sampleRate, endMs: tile.index * 1000 + gap.end * 1000 / sampleRate,
      leftConflict, rightConflict, offsetMs: write.pass.placement?.offsetMs, correlation: write.pass.placement?.correlation,
      sampleRate, withheldFrames: leftConflict && rightConflict ? gap.end - gap.start : Math.min(fadeFrames, gap.end - gap.start),
    });
    // With no agreement on either side, keeping the middle of the
    // incoming take would leave two small, misleading seams to repair.
    if (leftConflict && rightConflict) return false;
    if (leftConflict) gap.start += fadeFrames;
    if (rightConflict) gap.end -= fadeFrames;
    return gap.end > gap.start;
  });
  const repairs = repairableSilence(packed, write, ranges, sampleRate);
  const fills = repairs.length ? mergeRanges([...gaps, ...repairs]) : gaps;
  if (!fills.length) return false;

  // Silence repairs can start and end inside the same saved range.
  at = 0;
  for (let index = 0; index < fills.length; index++) {
    const fill = fills[index];
    while (at < ranges.length && ranges[at].end < fill.start) at++;
    const before = ranges[at];
    if (before && before.start < fill.start) {
      const start = Math.max(offset, before.start, fill.start - fadeFrames, fills[index - 1]?.end ?? 0);
      if (fill.start - start >= minimumOverlap) blendOverlap(packed, write, start, fill.start, true);
    }
    while (at < ranges.length && ranges[at].end <= fill.end) at++;
    const after = ranges[at];
    if (after && after.start <= fill.end) {
      const last = Math.min(end, after.end, fill.end + fadeFrames, fills[index + 1]?.start ?? end);
      if (last - fill.end >= minimumOverlap) blendOverlap(packed, write, fill.end, last, false);
    }
    const part = samples.subarray((fill.start - offset) * channels, (fill.end - offset) * channels);
    writePcm24(packed, fill.start * channels * pcm24Bytes, part);
  }
  if (gaps.length) tile.ranges = mergeRanges([...ranges, ...gaps]);
  return true;
}
