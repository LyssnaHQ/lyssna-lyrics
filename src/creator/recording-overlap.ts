import type { ReplayPacket } from "./recording-writer";
import { pcmView } from "./pcm24";
import { matchRecordingSamples, minimumShoulderMs, recordingSearchMs, type RecordingMatch } from "./recording-alignment";
import { decodeRecordingOpus } from "./recording-opus";
import { mixRecordedMono, replayMono, resampleReplay } from "./recording-pcm";
import { readRecordedTilesByKey, type RecordingTile as Tile } from "./recording-store";
import { channels } from "./recording-tiles";
import { mergeRanges, type Range } from "./recording-timeline";

// A short overlap can sit between the three correlation probes.
// Trust the clock only if all overlapping PCM agrees in both channels
// and enough of it is changing audio.
function matchesClock(packets: ReplayPacket[], tiles: Tile[], rate: number) {
  let needed = Math.ceil(rate * minimumShoulderMs / 1000);
  for (const { index, ranges, samples, opus } of tiles) {
    if (opus || !(samples instanceof Uint8Array)) return false;
    for (const { start, end } of ranges) {
      const view = pcmView(samples, start, end);
      if (!view) return false;
      for (const packet of packets) {
        if (packet.sampleRate !== rate || packet.suspect) return false;
        const input = packet.samples;
        const offset = packet.startFrame - index * rate;
        const from = Math.max(start, offset);
        const last = Math.min(input.length, (end - offset) * channels);
        for (let i = (from - offset) * channels, at = from * 6; i < last; i += 2, at += 6) {
          const left = view.getInt32(at, true) << 8 >> 8;
          const right = view.getInt32(at + 2, true) >> 8;
          if (left !== input[i] || right !== input[i + 1]) return false;
          if (needed && (left !== input[i - 2] || right !== input[i - 1]) &&
              Math.max(Math.abs(left), Math.abs(right)) >= 512) needed--;
        }
      }
    }
  }
  return !needed;
}

// A constant mono probe has zero energy after mean subtraction.
// Skip decoding tiles when no probe can identify a playback offset.
function varying({ samples }: ReplayPacket) {
  const first = samples[0] + samples[1];
  for (let i = channels; i < samples.length; i += channels) {
    if (samples[i] + samples[i + 1] !== first) return true;
  }
  return false;
}

export async function matchReplayPass(uri: string, packets: ReplayPacket[]) {
  const middle = Math.floor((packets.length - 1) / 2);
  const firstPacket = packets[0];
  const lastPacket = packets[packets.length - 1];
  if (!varying(firstPacket) && !varying(packets[middle]) && !varying(lastPacket)) return;
  const first = Math.max(0, Math.floor(firstPacket.startFrame / firstPacket.sampleRate - recordingSearchMs / 1000));
  const last = Math.floor((lastPacket.startFrame + lastPacket.samples.length / channels) / lastPacket.sampleRate + recordingSearchMs / 1000);
  if (last < first) return;
  const { sampleRate, tiles } = await readRecordedTilesByKey(uri, first, last);
  if (!tiles.length) return;
  // A literal match preserves the clock, even on a repeating signal.
  // Only a unique correlation peak can waive a rest's second check.
  if (matchesClock(packets, tiles, sampleRate)) return;

  const reference = new Float32Array((last - first + 1) * sampleRate);
  const ranges: Range[] = [];
  for (const { index, samples, opus, ranges: saved } of tiles) {
    const offset = (index - first) * sampleRate;
    const pcm = opus && samples instanceof Uint8Array
      ? await decodeRecordingOpus({ ...opus, bytes: samples }, sampleRate) : samples;
    for (const { start, end } of saved) {
      ranges.push({ start: offset + start, end: offset + end });
      mixRecordedMono(pcm, start, end, reference, offset);
    }
  }
  const covered = mergeRanges(ranges);
  const matches: RecordingMatch[] = [];
  for (const index of new Set([0, middle, packets.length - 1])) {
    const packet = resampleReplay(packets[index], sampleRate);
    const frames = Math.min(packet.samples.length / channels, Math.round(sampleRate * 0.085));
    const match = matchRecordingSamples(replayMono(packet.samples, frames), reference,
      packet.startFrame - first * sampleRate, covered, sampleRate);
    if (match) matches.push(match);
  }
  const best = matches.sort((left, right) => right.correlation - left.correlation)[0];
  if (best && matches.every(({ offset }) => Math.abs(offset - best.offset) <= sampleRate * 0.0005)) {
    return { offsetMs: best.offset * 1000 / sampleRate, correlation: best.correlation };
  }
}
