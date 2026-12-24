import type { DiagnosticFields } from "../diagnostics";
import { forgetRecording, indexRecording, recordingCode, recordingKey, resolveRecording } from "./recording-identity";
import { decodeRecordingOpus, opusSampleRate, type OpusRecording } from "./recording-opus";
import { matchRecordingSamples, recordingSearchMs, type RecordingMatch } from "./recording-alignment";
import { repairRecordingClicks } from "./recording-declick";
import { pcmWavHeader } from "./pcm-wav";

const legacySampleRate = 48_000;
const channels = 2;
const pcm24Bytes = 3;
const recordingEdgeToleranceMs = 250;
const v4HeadMs = 2;
// Spotify rounds duration to milliseconds. Never seal a missing audio block.
const v4TailMs = 1;
const recordingGapToleranceMs = 60;
const recordingSealVersion = 2;
const stitchMs = 8;

export function dropoutLimits(rate: number) {
  return { minimum: 128, limit: Math.round(rate * recordingSearchMs / 1000), shoulder: Math.round(rate * .001), edge: 4096 };
}

export type RecordingPass = {
  track?: RecordedSongInfo;
  report?: (event: string, fields: DiagnosticFields) => void;
  queuedAt?: number;
  check?: GapCheck | null;
  placement?: { offsetMs: number; correlation?: number };
};

export type ReplayPacket = {
  uri: string;
  duration: number;
  startFrame: number;
  sampleRate: number;
  samples: Int32Array;
  suspect?: boolean;
  pass: RecordingPass;
};
export type SavedRecording = { version: RecordingVersion; blob: Blob; startMs: number; endMs: number; full: boolean };

type Range = { start: number; end: number };
type Tile = {
  uri: string; index: number; samples: Int16Array | Uint8Array; ranges: Range[];
  opus?: Omit<OpusRecording, "bytes">;
};
type TileTiming = Pick<Tile, "index" | "ranges">;
export type RecordedSongInfo = { uri: string; title: string; artists: string; album?: string; cover?: string; duration?: number };
type TrackRecording = { track?: RecordedSongInfo; uri: string; isrc?: string; frames: number; sampleRate?: number; bytes?: number; savedAt?: number; duration?: number;
  sealed?: boolean; sealVersion?: number; checkedGaps?: boolean; version?: 2 | 3 | 4 };
export type RecordingVersion = 1 | 2 | 3 | 4;
export type RecordingCoverage = { legacy?: RecordingCoverage; version?: RecordingVersion; uri: string; frames: number; sampleRate: number; sealed?: boolean };
type RecordingEdges = { leadingZeroFrames: number; trailingZeroFrames: number; inspectedFrames: number };
export type RecordingUpdate = RecordingCoverage & {
  seconds: number[]; duration?: number; missingFrames?: number; edges?: RecordingEdges;
};

// Serialize writes for the same song across Spotify windows.
function withRecordingWrite<T>(uri: string, write: () => Promise<T>): Promise<T> {
  return navigator.locks ? navigator.locks.request(`lyssna-recording:${uri}`, write) : write();
}

export function couldBeComplete(frames: number, duration: number, sampleRate: number) {
  const total = Math.round(duration * sampleRate / 1000);
  return total > 0 && frames >= Math.max(total * 0.95, total - Math.round(sampleRate * 0.56));
}

export function recordingPercent(saved: RecordingCoverage | undefined, duration: number, full: boolean) {
  if (!saved?.frames || duration <= 0) return;
  return full || saved.sealed ? 100 : Math.max(1, Math.min(99, Math.round(100 * saved.frames / (duration * saved.sampleRate / 1000))));
}

export function previousPercent(saved: RecordingCoverage | undefined, duration: number) {
  if (!saved?.legacy || saved.sealed) return;
  return saved.legacy.sealed ? 100 : recordingPercent(saved.legacy, duration, false);
}

export function recordingLabel(percent: number, legacy?: number) {
  return legacy === undefined ? percent + "%" : percent + "% / " + legacy + "%";
}

let database: Promise<IDBDatabase> | undefined;
function openRecording() {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("lyssna-ttml-recorded-audio", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("tiles", { keyPath: ["uri", "index"] });
      request.result.createObjectStore("tracks", { keyPath: "uri" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      resolve(db);
    };
    request.onerror = () => { database = undefined; reject(request.error); };
  });
}

function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function complete(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

const tileRange = (uri: string, first = 0, last = Number.MAX_SAFE_INTEGER) => IDBKeyRange.bound([uri, first], [uri, last]);
// Older builds only read bare Spotify URIs, so they never treat compressed bytes as PCM.
const opusUri = (uri: string) => `opus:${uri}`;
const recordingUri = (uri: string) => uri.replace(/^opus:/, "");
const v3Uri = (uri: string) => "v3:" + uri;
const upgradeUri = (uri: string) => "v4:" + uri;
const publicUri = (uri: string) => recordingUri(uri).replace(/^v[34]:/, "");

// Bare keys can contain V1, V2 or V3. A separate V3 key was used for
// in-progress upgrades and survives after the original is removed.
async function recordingLocation(store: IDBObjectStore, uri: string, latest: boolean): Promise<{ key: string; legacy?: RecordingCoverage }> {
  if (uri.startsWith("v4:") || uri.startsWith("v3:")) return { key: uri };
  const read = (key: string) => result<TrackRecording | undefined>(store.get(key));
  const [base, encoded, v3, encodedV3, current] = await Promise.all([
    read(uri), read(opusUri(uri)), read(v3Uri(uri)), read(opusUri(v3Uri(uri))), read(upgradeUri(uri)),
  ]);
  if (hasVerifiedSeal(current) || !(base || encoded || v3 || encodedV3)) return { key: upgradeUri(uri) };
  const key = base || encoded ? uri : v3Uri(uri);
  if (!latest) return { key };
  const [raw, compact] = key === uri ? [base, encoded] : [v3, encodedV3];
  return { key: upgradeUri(uri), legacy: {
    uri, version: raw?.version ?? compact?.version ?? 1, frames: (raw?.frames ?? 0) + (compact?.frames ?? 0),
    sampleRate: compact?.sampleRate ?? raw?.sampleRate ?? legacySampleRate,
    sealed: hasVerifiedSeal(raw) || hasVerifiedSeal(compact),
  } };
}

async function storageKey(store: IDBObjectStore, uri: string, latest = false) {
  return (await recordingLocation(store, uri, latest)).key;
}

async function latestLocation(uri: string) {
  const db = await openRecording();
  return recordingLocation(db.transaction("tracks").objectStore("tracks"), uri, true);
}
const coverage = (ranges: Range[]) => ranges.reduce((sum, { start, end }) => sum + end - start, 0);
const tileBytes = (tile: Tile) => tile.samples.byteLength +
  (tile.opus ? tile.opus.packetSizes.byteLength + tile.opus.description.byteLength : 0);
const hasVerifiedSeal = (track: TrackRecording | undefined) => track?.sealed === true && track.sealVersion === recordingSealVersion;

function mergeRanges(ranges: Range[], tolerance = 0) {
  const merged: Range[] = [];
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous && range.start <= previous.end + tolerance) previous.end = Math.max(previous.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

function unrecordedRanges(ranges: Range[], start: number, end: number) {
  const missing: Range[] = [];
  let next = start;
  for (const range of ranges) {
    if (range.start >= end) break;
    if (range.start > next) missing.push({ start: next, end: range.start });
    next = Math.max(next, range.end);
    if (next >= end) break;
  }
  if (next < end) missing.push({ start: next, end });
  return missing;
}

function packPcm24(samples: Int32Array | Int16Array) {
  const packed = new Uint8Array(samples.length * pcm24Bytes);
  // Preserve older 16-bit samples exactly by putting their bits in the upper two bytes.
  const shift = samples instanceof Int16Array ? 8 : 0;
  for (let i = 0, offset = 0; i < samples.length; i++, offset += pcm24Bytes) {
    const value = samples[i] << shift;
    packed[offset] = value;
    packed[offset + 1] = value >> 8;
    packed[offset + 2] = value >> 16;
  }
  return packed;
}

type TileWrite = { offset: number; samples: Int32Array; pass: RecordingPass };

function writeTiles(packets: ReplayPacket[], framesPerTile: number) {
  const changes = new Map<number, TileWrite[]>();
  for (const { startFrame, samples, duration, pass, suspect } of packets) {
    if (suspect) continue;
    const end = Math.min(startFrame + samples.length / channels, Math.ceil(duration * framesPerTile / 1000));
    for (let frame = Math.max(startFrame, 0); frame < end;) {
      const index = Math.floor(frame / framesPerTile);
      const offset = frame - index * framesPerTile;
      const next = Math.min(end, (index + 1) * framesPerTile);
      const part = samples.subarray((frame - startFrame) * channels, (next - startFrame) * channels);
      const write = { offset, samples: part, pass };
      const existing = changes.get(index);
      if (existing) existing.push(write);
      else changes.set(index, [write]);
      frame = next;
    }
  }
  return changes;
}

function resampleReplay(packet: ReplayPacket, sampleRate: number): ReplayPacket {
  if (sampleRate === packet.sampleRate) return packet;
  const ratio = sampleRate / packet.sampleRate;
  const frames = packet.samples.length / channels;
  const startFrame = Math.round(packet.startFrame * ratio);
  const endFrame = Math.round((packet.startFrame + frames) * ratio);
  const samples = new Int32Array((endFrame - startFrame) * channels);
  for (let index = 0; index < endFrame - startFrame; index++) {
    const source = Math.max(0, Math.min(frames - 1, (startFrame + index) / ratio - packet.startFrame));
    const first = Math.floor(source);
    const next = Math.min(frames - 1, first + 1);
    for (let channel = 0; channel < channels; channel++) {
      const before = packet.samples[first * channels + channel];
      const after = packet.samples[next * channels + channel];
      samples[index * channels + channel] = Math.round(before + (after - before) * (source - first));
    }
  }
  return { ...packet, sampleRate, startFrame, samples };
}

function replayMono(samples: Int32Array, frames: number) {
  const mono = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    mono[frame] = (samples[frame * channels] + samples[frame * channels + 1]) / (2 * 0x800000);
  }
  return mono;
}

function pcm24(bytes: Uint8Array, offset: number) {
  return (bytes[offset] << 8 | bytes[offset + 1] << 16 | bytes[offset + 2] << 24) >> 8;
}

function joinTileWrites(writes: TileWrite[]) {
  const joined: TileWrite[] = [];
  for (let first = 0; first < writes.length;) {
    const write = writes[first];
    let length = write.samples.length;
    let last = first + 1;
    while (last < writes.length && writes[last].pass === write.pass &&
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

function compareOverlap(packed: Uint8Array, write: TileWrite, { start, end }: Range) {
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
  const floor = (last - first) * 4096 ** 2;
  const energy = savedEnergy + incomingEnergy;
  if (energy > floor && error <= 0.1 * energy) return "match";
  // Silence and fades don't give us enough evidence to reject a join.
  if (Math.min(savedEnergy, incomingEnergy) > floor && error > 0.5 * energy) return "conflict";
}

function blendOverlap(packed: Uint8Array, write: TileWrite, { start, end }: Range, towardIncoming: boolean) {
  if (compareOverlap(packed, write, { start, end }) !== "match") return;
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
  const minimumFrames = Math.round(sampleRate * 0.025);
  const shoulder = Math.round(sampleRate * stitchMs / 1000);
  const end = write.offset + write.samples.length / channels;
  const repairs: Range[] = [];
  for (const range of ranges) {
    const first = Math.max(range.start, write.offset);
    const last = Math.min(range.end, end);
    if (last - first < minimumFrames) continue;
    let quietFrom = first;
    let audible = 0;
    for (let frame = first; frame <= last; frame++) {
      const at = frame * channels * pcm24Bytes;
      if (frame < last && Math.abs(pcm24(packed, at)) < 512 && Math.abs(pcm24(packed, at + pcm24Bytes)) < 512) {
        const sample = (frame - write.offset) * channels;
        if (Math.abs(write.samples[sample]) > 4096 || Math.abs(write.samples[sample + 1]) > 4096) audible++;
        continue;
      }
      const length = frame - quietFrom;
      if (length >= minimumFrames && audible >= length * 0.3 && (
        (quietFrom - shoulder >= first && compareOverlap(packed, write, { start: quietFrom - shoulder, end: quietFrom }) === "match") ||
        (frame + shoulder <= last && compareOverlap(packed, write, { start: frame, end: frame + shoulder }) === "match")
      )) repairs.push({ start: quietFrom, end: frame });
      quietFrom = frame + 1;
      audible = 0;
    }
  }
  return repairs;
}

function writeRecordingTile(packed: Uint8Array, tile: Tile, write: TileWrite, sampleRate: number) {
  const { offset, samples } = write;
  const end = offset + samples.length / channels;
  const fadeFrames = Math.round(sampleRate * stitchMs / 1000);
  const minimumOverlap = Math.ceil(fadeFrames / 2);
  // A hard cut between conflicting takes can repeat or skip audio. Leave
  // a small gap for an independent pass to verify both sides before sealing.
  const gaps = unrecordedRanges(tile.ranges, offset, end).filter(gap => {
    const before = tile.ranges.find(range => range.end === gap.start);
    const after = tile.ranges.find(range => range.start === gap.end);
    const left = Math.max(offset, before?.start ?? gap.start, gap.start - fadeFrames);
    const right = Math.min(end, after?.end ?? gap.end, gap.end + fadeFrames);
    const leftConflict = gap.start - left >= minimumOverlap && compareOverlap(packed, write, { start: left, end: gap.start }) === "conflict";
    const rightConflict = right - gap.end >= minimumOverlap && compareOverlap(packed, write, { start: gap.end, end: right }) === "conflict";
    if (leftConflict || rightConflict) write.pass.report?.("recording-join-conflict", {
      startMs: tile.index * 1000 + gap.start * 1000 / sampleRate, endMs: tile.index * 1000 + gap.end * 1000 / sampleRate,
      leftConflict, rightConflict, offsetMs: write.pass.placement?.offsetMs, correlation: write.pass.placement?.correlation,
    });
    if (leftConflict) gap.start += fadeFrames;
    if (rightConflict) gap.end -= fadeFrames;
    return gap.end > gap.start;
  });
  const fills = mergeRanges([...gaps, ...repairableSilence(packed, write, tile.ranges, sampleRate)]);
  if (!fills.length) return false;

  for (const [index, fill] of fills.entries()) {
    const before = tile.ranges.find(({ start, end }) => start < fill.start && end >= fill.start);
    const after = tile.ranges.find(({ start, end }) => start <= fill.end && end > fill.end);
    if (before) {
      const start = Math.max(offset, before.start, fill.start - fadeFrames, fills[index - 1]?.end ?? 0);
      if (fill.start - start >= minimumOverlap) blendOverlap(packed, write, { start, end: fill.start }, true);
    }
    if (after) {
      const last = Math.min(end, after.end, fill.end + fadeFrames, fills[index + 1]?.start ?? end);
      if (last - fill.end >= minimumOverlap) blendOverlap(packed, write, { start: fill.end, end: last }, false);
    }
    const part = samples.subarray((fill.start - offset) * channels, (fill.end - offset) * channels);
    packed.set(packPcm24(part), fill.start * channels * pcm24Bytes);
  }
  tile.ranges = mergeRanges([...tile.ranges, ...gaps]);
  return true;
}

async function matchReplayPass(uri: string, packets: ReplayPacket[]) {
  const firstPacket = packets[0];
  const lastPacket = packets[packets.length - 1];
  const first = Math.max(0, Math.floor(firstPacket.startFrame / firstPacket.sampleRate - recordingSearchMs / 1000));
  const last = Math.floor((lastPacket.startFrame + lastPacket.samples.length / channels) / lastPacket.sampleRate + recordingSearchMs / 1000);
  if (last < first) return;
  const { sampleRate, tiles } = await readRecordedTiles(uri, first, last);
  if (!tiles.length) return;

  const reference = new Float32Array((last - first + 1) * sampleRate);
  const ranges: Range[] = [];
  for (const { index, samples, opus, ranges: saved } of tiles) {
    const offset = (index - first) * sampleRate;
    const pcm = opus && samples instanceof Uint8Array
      ? await decodeRecordingOpus({ ...opus, bytes: samples.slice() }, sampleRate) : samples;
    for (const { start, end } of saved) {
      ranges.push({ start: offset + start, end: offset + end });
      for (let frame = start; frame < end; frame++) {
        const at = frame * channels;
        reference[offset + frame] = pcm instanceof Int16Array
          ? (pcm[at] + pcm[at + 1]) / (2 * 0x8000)
          : (pcm24(pcm, at * pcm24Bytes) + pcm24(pcm, (at + 1) * pcm24Bytes)) / (2 * 0x800000);
      }
    }
  }
  const covered = mergeRanges(ranges);
  const probeIndexes = new Set([0, Math.floor((packets.length - 1) / 2), packets.length - 1]);
  const matches: RecordingMatch[] = [];
  for (const index of probeIndexes) {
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

type ReportAlignment = (match: { offsetMs: number; correlation: number }) => void;

async function alignReplayPass(uri: string, packets: ReplayPacket[], onAligned: ReportAlignment) {
  const pass = packets[0].pass;
  if (pass.placement) return;
  const match = await matchReplayPass(uri, packets).catch(() => undefined);
  pass.placement = match ?? { offsetMs: 0 };
  if (match) onAligned(match);
}

function recordingTimeline(tiles: TileTiming[], sampleRate: number, total: number, duration: number, v4: boolean) {
  const edgeTolerance = Math.round(sampleRate * recordingEdgeToleranceMs / 1000);
  const gapTolerance = Math.round(sampleRate * recordingGapToleranceMs / 1000);
  const timeline = mergeRanges(tiles.flatMap(({ index, ranges }) => ranges.map(({ start, end }) => ({
    start: index * sampleRate + start, end: Math.min(total, index * sampleRate + end),
  })).filter(({ start, end }) => end > start)));
  const ranges = v4 ? timeline : mergeRanges(timeline, gapTolerance);
  const head = v4 ? Math.round(sampleRate * v4HeadMs / 1000) : edgeTolerance;
  const tail = v4 ? Math.round(sampleRate * v4TailMs / 1000) : edgeTolerance;
  const full = timeline.length === 1 && timeline[0].start <= head && timeline[0].end >= total - tail &&
    couldBeComplete(coverage(timeline), duration, sampleRate);
  return { timeline, ranges, full };
}

type GapCheck = { leftStart: number; start: number; end: number; nextGap?: number; probes: ReplayPacket[] };

// Match the audio on each side independently. A capture stall can insert
// silence, lose samples, or do both, so its length is not the clock shift.
function shoulderOffset(samples: Float32Array, reference: Float32Array, nominal: number, radius: number, rate: number) {
  function score(a: Float32Array, at: number, stride: number) {
    let aa = 0, bb = 0, ab = 0;
    for (let i = 1; i < a.length; i += stride) {
      const x = a[i] - .85 * a[i - 1];
      const y = reference[at + i] - .85 * reference[at + i - 1];
      aa += x * x;
      bb += y * y;
      ab += x * y;
    }
    return aa * stride > a.length * 1e-8 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
  }
  let best = 0, position = -1;
  const first = Math.max(0, nominal - radius);
  const last = Math.min(reference.length - samples.length, nominal + radius);
  for (let i = first; i <= last; i++) {
    const match = score(samples, i, 32);
    if (match > best) { best = match; position = i; }
  }
  if (best < .94) return;
  // A sustained note can give one broad peak. Refine it at full resolution
  // and reject competing peaks outside the same neighborhood.
  const coarse = position;
  const separation = Math.round(rate * .003);
  let fine = score(samples, position, 1);
  for (let i = first; i <= last; i++) {
    if (score(samples, i, 32) < best - .015) continue;
    const match = score(samples, i, 1);
    if (Math.abs(i - coarse) >= separation) {
      if (match > .95) return;
    } else if (match > fine) {
      fine = match;
      position = i;
    }
  }
  if (fine < .96) return;
  return position - nominal;
}

async function pcmRange(store: IDBObjectStore, key: string, start: number, end: number, rate: number) {
  const tiles = await result<Tile[]>(store.getAll(tileRange(key, Math.floor(start / rate), Math.floor((end - 1) / rate))));
  const bytes = new Uint8Array((end - start) * 6);
  let cursor = start;
  for (const tile of tiles) {
    if (!(tile.samples instanceof Uint8Array) || tile.opus) return;
    const base = tile.index * rate;
    for (const range of tile.ranges) {
      const from = Math.max(base + range.start, start), to = Math.min(base + range.end, end);
      if (to <= from) continue;
      if (from !== cursor) return;
      bytes.set(tile.samples.subarray((from - base) * 6, (to - base) * 6), (from - start) * 6);
      cursor = to;
    }
  }
  if (cursor === end) return bytes;
}

function mono24(bytes: Uint8Array) {
  const mono = new Float32Array(bytes.length / 6);
  for (let i = 0; i < mono.length; i++)
    mono[i] = (pcm24(bytes, i * 6) + pcm24(bytes, i * 6 + 3)) / 0x1000000;
  return mono;
}

// Anchor the track start. Move only the contiguous section after the gap,
// leaving any newly exposed audio missing until the next pass supplies it.
async function shiftSection(store: IDBObjectStore, key: string, rate: number, part: Range, shift: number,
  boundary: number, seconds: number[]) {
  const from = Math.max(boundary, part.start + shift), to = Math.min(part.end, part.end + shift);
  const first = Math.floor(Math.min(from, part.start) / rate), last = Math.floor((part.end - 1) / rate);
  // Copy against the shift direction so later reads always see the original
  // samples. Bound memory even for gaps far from either end of a song.
  for (let i = first; i <= last; i++) {
    const index = shift > 0 ? last - (i - first) : i;
    const tile = await result<Tile | undefined>(store.get([key, index]));
    if (!tile || !(tile.samples instanceof Uint8Array) || tile.opus)
      throw new Error("Missing raw recording tile during gap repair.");
    const base = tile.index * rate;
    if (tile.ranges.some(r => base + r.start < part.end && base + r.end > part.start &&
        (base + r.start < part.start || base + r.end > part.end)))
      throw new Error("Recording duration changed during gap repair.");
    const start = Math.max(from, base), end = Math.min(to, base + rate);
    const pcm = tile.samples;
    pcm.fill(0, Math.max(0, part.start - base) * 6, Math.max(0, Math.min(rate, part.end - base)) * 6);
    tile.ranges = tile.ranges.filter(r => base + r.end <= part.start || base + r.start >= part.end);
    if (end > start) {
      const bytes = await pcmRange(store, key, start - shift, end - shift, rate);
      if (!bytes) throw new Error("Incomplete source audio during gap repair.");
      pcm.set(bytes, (start - base) * 6);
      tile.ranges = mergeRanges([...tile.ranges, { start: start - base, end: end - base }]);
    }
    store.put(tile);
    seconds.push(tile.index);
  }
  return (part.end - part.start) - (to - from);
}

async function inspectGap(store: IDBObjectStore, key: string, rate: number, duration: number,
  pass: RecordingPass, packets: ReplayPacket[], seconds: number[]) {
  const total = Math.ceil(rate * duration / 1000);
  const probe = Math.round(rate * .07);
  const radius = Math.round(rate * recordingSearchMs / 1000);
  const margin = radius + probe;
  const endOf = (packet: ReplayPacket) => packet.startFrame + packet.samples.length / channels;
  const layout = async () => recordingTimeline(await readTileTimings(store, key), rate, total, duration, true).timeline;
  if (pass.check === undefined) {
    const timeline = await layout();
    pass.check = null;
    for (let i = 1; i < timeline.length; i++) {
      const a = timeline[i - 1], b = timeline[i];
      const length = b.start - a.end;
      if (length > radius || a.end - a.start < probe || b.end - b.start < probe ||
          packets[0].startFrame >= b.start + margin) continue;
      // A previous join can leave the end of the saved take unusable.
      // Retain up to eight more windows within this same contiguous take.
      const leftStart = Math.max(a.start, a.end - 9 * probe);
      pass.check = { leftStart, start: a.end, end: b.start, nextGap: timeline[i + 1] ? b.end : undefined, probes: [] };
      break;
    }
  }
  const check = pass.check;
  if (!check) return 0;
  const ready = endOf(packets[packets.length - 1]) >= Math.min(check.end + margin, total - Math.round(rate * v4TailMs / 1000));
  // Keep enough context to inspect this gap, but never write through a
  // second gap in the same batch, even after re-anchoring the take.
  function limitWrites(boundary: number) {
    while (packets.length && packets.at(-1)!.startFrame >= boundary) packets.pop();
    const last = packets.at(-1);
    if (last && endOf(last) > boundary) last.samples = last.samples.subarray(0, (boundary - last.startFrame) * channels);
  }
  if (check.nextGap !== undefined) limitWrites(check.nextGap);
  // Withhold all packets touching this gap. A second dropout or interrupted
  // pass must not turn the missing range into a verified recording.
  for (let i = 0; i < packets.length;) {
    const packet = packets[i];
    if (endOf(packet) <= check.leftStart - radius || packet.startFrame >= check.end + margin) { i++; continue; }
    const last = check.probes.at(-1);
    if (last && endOf(last) !== packet.startFrame) check.probes.length = 0;
    check.probes.push({ ...packet });
    if (packet.startFrame < check.end && endOf(packet) > check.start) packets.splice(i, 1);
    else i++;
  }
  if (!ready) return 0;
  pass.check = undefined;
  const first = check.probes[0]?.startFrame;
  if (first === undefined || first > check.start - probe || endOf(check.probes.at(-1)!) < check.end + probe) return 0;
  const left = await pcmRange(store, key, check.leftStart, check.start, rate);
  const right = await pcmRange(store, key, check.end, check.end + probe, rate);
  if (!left || !right) return 0;
  const reference = new Float32Array(endOf(check.probes.at(-1)!) - first);
  for (const packet of check.probes)
    reference.set(replayMono(packet.samples, packet.samples.length / channels), packet.startFrame - first);
  const after = shoulderOffset(mono24(right), reference, check.end - first, radius, rate);
  const saved = mono24(left);
  let fillStart = check.start;
  let before: number | undefined;
  for (let end = check.start; end - probe >= check.leftStart; end -= probe) {
    if (end + radius < first || (end < check.start && after === undefined)) break;
    const offset = end - probe - check.leftStart;
    before = shoulderOffset(saved.subarray(offset, offset + probe), reference, end - probe - first, radius, rate);
    if (before === undefined) continue;
    // Join inside the verified window when bypassing a damaged edge.
    if (end < check.start) fillStart = end - Math.floor(probe / 2);
    break;
  }
  if (before === undefined || after === undefined || Math.abs(after - before) > radius) {
    pass.report?.("recording-gap-unmatched", {
      startMs: check.start * 1000 / rate, endMs: check.end * 1000 / rate,
      leftMatched: before !== undefined, rightMatched: after !== undefined,
    });
    return 0;
  }
  // A second zero run is only a verified musical rest if both surrounding
  // waveforms and both boundaries recur at the same relative positions.
  const suspects = check.probes.filter(packet => packet.suspect &&
    endOf(packet) > fillStart + before - probe && packet.startFrame < check.end + after + probe);
  if (suspects.length && (fillStart !== check.start || suspects.length !== 1 || before !== after ||
      Math.abs(suspects[0].startFrame - before - check.start) > 1 ||
      Math.abs(endOf(suspects[0]) - after - check.end) > 1)) return 0;
  const timeline = await layout();
  const part = timeline.find((range, i) => range.start === check.end && timeline[i - 1]?.end === check.start);
  if (!part || part.end - part.start <= Math.abs(after - before)) return 0;
  // A backwards correction can overlap the anchored left take. Verify the
  // full duplicate in both channels before trimming anything from the right.
  const fillEnd = check.end + after - before;
  if (fillStart < check.start) {
    // Reopen only the matched interval, in the same transaction as its
    // replacement. The probes are contiguous and cover both verified joins.
    if (fillEnd <= fillStart || fillStart + before < first ||
        fillEnd + before > endOf(check.probes.at(-1)!)) return 0;
    for (let index = Math.floor(fillStart / rate); index * rate < check.start; index++) {
      const tile = await result<Tile>(store.get([key, index]));
      const base = index * rate;
      const cut = { start: fillStart - base, end: check.start - base };
      tile.ranges = tile.ranges.flatMap(range => unrecordedRanges([cut], range.start, range.end));
      store.put(tile);
      seconds.push(index);
    }
    // The probes below supply the entire replacement, including any
    // packets from this batch that were previously outside the hole.
    const from = fillStart + before, to = fillEnd + before;
    for (let i = packets.length - 1; i >= 0; i--) {
      const packet = packets[i];
      if (packet.startFrame >= to || endOf(packet) <= from) continue;
      if (packet.startFrame < from) {
        packet.samples = packet.samples.subarray(0, (from - packet.startFrame) * channels);
      } else if (endOf(packet) > to) {
        packet.samples = packet.samples.subarray((to - packet.startFrame) * channels);
        packet.startFrame = to;
      } else packets.splice(i, 1);
    }
  } else if (fillEnd < check.start) {
    if (fillEnd < 0) return 0;
    const original = await pcmRange(store, key, fillEnd, check.start, rate);
    const repeat = await pcmRange(store, key, check.end, check.end + check.start - fillEnd, rate);
    if (!original || !repeat) return 0;
    let error = 0, energy = 0;
    for (let at = 0; at < original.length; at += pcm24Bytes) {
      const a = pcm24(original, at), b = pcm24(repeat, at);
      error += (a - b) ** 2;
      energy += a ** 2 + b ** 2;
    }
    if (!energy || error > 0.05 * energy) return 0;
  }
  const removed = after === before ? 0 :
    await shiftSection(store, key, rate, part, after - before, fillStart, seconds);
  pass.report?.("recording-gap-aligned", {
    startMs: check.start * 1000 / rate, endMs: check.end * 1000 / rate,
    shiftMs: (after - before) * 1000 / rate, removedFrames: removed, replacedMs: (check.start - fillStart) * 1000 / rate,
  });
  // Re-anchor this pass to the left shoulder, then fill from the uninterrupted take.
  if (pass.placement) pass.placement.offsetMs -= before * 1000 / rate;
  for (const packet of packets) packet.startFrame -= before;
  if (check.nextGap !== undefined) limitWrites(check.nextGap + Math.min(0, after - before));
  if (fillEnd > fillStart) {
    for (const packet of check.probes) {
      const original = packet.startFrame - before;
      const start = Math.max(fillStart, original);
      const end = Math.min(fillEnd, original + packet.samples.length / channels);
      if (end > start) packets.push({ ...packet, suspect: false, startFrame: start,
        samples: packet.samples.subarray((start - original) * channels, (end - original) * channels) });
    }
    packets.sort((a, b) => a.startFrame - b.startFrame);
  }
  return removed + check.start - fillStart;
}

// Measure the saved edges once during the existing completion scan. This
// includes any overlap corrections and never adds audio samples to the log.
function measureEdges(tile: Tile, rate: number, total: number, edges: RecordingEdges) {
  const pcm = tile.samples;
  if (!(pcm instanceof Uint8Array)) return;
  const base = tile.index * rate;
  const audible = (frame: number) => {
    const at = frame * channels * pcm24Bytes;
    return pcm24(pcm, at) !== 0 || pcm24(pcm, at + pcm24Bytes) !== 0;
  };
  for (const range of tile.ranges) {
    const first = base + range.start;
    const last = Math.min(total, base + range.end);
    for (let i = first; i < Math.min(last, edges.leadingZeroFrames); i++) {
      if (audible(i - base)) { edges.leadingZeroFrames = i; break; }
    }
    for (let i = last - 1; i >= Math.max(first, total - edges.trailingZeroFrames); i--) {
      if (audible(i - base)) { edges.trailingZeroFrames = total - i - 1; break; }
    }
  }
}

async function sealRecording(tracks: IDBObjectStore, tiles: IDBObjectStore, record: TrackRecording, duration: number) {
  const rate = record.sampleRate!;
  if (!couldBeComplete(record.frames, duration, rate)) return;
  const total = Math.ceil(duration * rate / 1000);
  const inspectedFrames = Math.min(total, Math.round(rate * recordingEdgeToleranceMs / 1000));
  const edges = { leadingZeroFrames: inspectedFrames, trailingZeroFrames: inspectedFrames, inspectedFrames };
  const timings = await readTileTimings(tiles, record.uri, tile => measureEdges(tile, rate, total, edges));
  if (!recordingTimeline(timings, rate, total, duration, true).full) return;
  tracks.put({ ...record, sealed: true, sealVersion: recordingSealVersion });
  const uri = publicUri(record.uri);
  deleteRecordingEntries(tracks.transaction, uri);
  deleteRecordingEntries(tracks.transaction, v3Uri(uri));
  return edges;
}

// Earlier V4 builds accepted some short blocks of digital silence. Inspect
// each recording once, carrying a run across one-second storage boundaries.
// Only change coverage. Keep the original PCM until a repair succeeds.
async function checkV4Gaps(tiles: IDBObjectStore, tracks: IDBObjectStore, record: TrackRecording) {
  const rate = record.sampleRate ?? legacySampleRate;
  const { minimum, limit, shoulder, edge } = dropoutLimits(rate);
  const gaps: Range[] = [];
  let expected = -1, zeroStart = -1, lastSignal = -Infinity;
  const timings = await readTileTimings(tiles, record.uri, ({ index, samples, ranges }) => {
    if (!(samples instanceof Uint8Array)) return;
    const base = index * rate;
    for (const { start, end } of ranges) {
      if (base + start !== expected) {
        zeroStart = -1;
        lastSignal = -Infinity;
      }
      expected = base + end;
      for (let i = start; i < end; i++) {
        const at = i * channels * pcm24Bytes;
        const peak = Math.max(Math.abs(pcm24(samples, at)), Math.abs(pcm24(samples, at + pcm24Bytes)));
        const frame = base + i;
        if (!peak) {
          if (zeroStart < 0) zeroStart = frame;
          continue;
        }
        if (zeroStart >= 0 && zeroStart - lastSignal <= shoulder && frame - zeroStart >= minimum &&
            frame - zeroStart <= limit && peak >= edge) gaps.push({ start: zeroStart, end: frame });
        zeroStart = -1;
        if (peak >= edge) lastSignal = frame;
      }
    }
  });
  const affected = new Map<number, Range[]>();
  for (const { start, end } of gaps) {
    for (let index = Math.floor(start / rate); index * rate < end; index++) {
      const ranges = affected.get(index) ?? [];
      ranges.push({ start: Math.max(0, start - index * rate), end: Math.min(rate, end - index * rate) });
      affected.set(index, ranges);
    }
  }
  for (const [index, holes] of affected) {
    const tile = await result<Tile>(tiles.get([record.uri, index]));
    tile.ranges = tile.ranges.flatMap(({ start, end }) => unrecordedRanges(holes, start, end));
    tiles.put(tile);
  }
  const duration = record.duration ?? record.track?.duration;
  record.frames -= coverage(gaps);
  record.sealed = hasVerifiedSeal(record) && !gaps.length && !!duration &&
    recordingTimeline(timings, rate, Math.ceil(rate * duration / 1000), duration, true).full;
  record.checkedGaps = true;
  tracks.put(record);
  return [...affected.keys()];
}

async function recheckV4(db: IDBDatabase, key: string) {
  const transaction = db.transaction(["tiles", "tracks"], "readwrite");
  const done = complete(transaction);
  const tracks = transaction.objectStore("tracks");
  try {
    const record = await result<TrackRecording | undefined>(tracks.get(key));
    if (record?.version === 4 && !record.checkedGaps) {
      const seconds = await checkV4Gaps(transaction.objectStore("tiles"), tracks, record);
      await done;
      if (typeof window !== "undefined") {
        const detail: RecordingUpdate = { uri: publicUri(key), version: 4, frames: record.frames, seconds,
          duration: record.duration, sampleRate: record.sampleRate ?? legacySampleRate, sealed: record.sealed };
        indexRecording({ key: detail.uri, duration: detail.duration, isrc: record.isrc, coverage: detail });
        window.dispatchEvent(new CustomEvent(savedAudioUpdated, { detail }));
      }
    } else await done;
    return record;
  } catch (error) {
    try { transaction.abort(); } catch { /* Already aborted. */ }
    await done.catch(() => {});
    throw error;
  }
}

async function savePackets(uri: string, packets: ReplayPacket[]) {
  const db = await openRecording();
  const transaction = db.transaction(["tiles", "tracks"], "readwrite");
  const done = complete(transaction);
  const tiles = transaction.objectStore("tiles");
  const tracks = transaction.objectStore("tracks");
  const duration = packets[0].duration;
  let summary: RecordingUpdate | undefined;
  try {
    const previous = await result<TrackRecording | undefined>(tracks.get(uri));
    if (previous?.version === 4 && !previous.checkedGaps) await checkV4Gaps(tiles, tracks, previous);
    const sampleRate = previous?.sampleRate ?? packets[0].sampleRate;
    if (previous && hasVerifiedSeal(previous)) {
      summary = { uri, sampleRate, frames: previous.frames, sealed: true, seconds: [] };
    } else {
      const aligned = packets.map((packet) => {
        const resampled = resampleReplay(packet, sampleRate);
        const offset = Math.round((packet.pass.placement?.offsetMs ?? 0) * sampleRate / 1000);
        return { ...resampled, startFrame: resampled.startFrame + offset };
      });
      const seconds: number[] = [];
      const pass = packets[0].pass;
      const removed = previous && pass.check !== null
        ? await inspectGap(tiles, uri, sampleRate, duration, pass, aligned, seconds) : 0;
      const changes = writeTiles(aligned, sampleRate);
      const next: TrackRecording = {
        uri, sampleRate, frames: (previous?.frames ?? 0) - removed, bytes: previous ? previous.bytes : 0, savedAt: Date.now(),
        isrc: previous?.isrc ?? recordingCode(publicUri(uri)),
        track: previous?.track ?? pass.track ?? (!previous
          ? (await result<TrackRecording | undefined>(tracks.get(publicUri(uri))))?.track : undefined),
        duration: duration || previous?.duration,
        version: 4, checkedGaps: true,
      };
      let writtenThrough = 0;
      await Promise.all([...changes].map(async ([index, writes]) => {
        const existing = await result<Tile | undefined>(tiles.get([uri, index]));
        const tile: Tile = existing ?? { uri, index, samples: new Uint8Array(sampleRate * channels * pcm24Bytes), ranges: [] };
        const previousBytes = existing ? tileBytes(tile) : 0;
        const packed = tile.samples instanceof Int16Array ? packPcm24(tile.samples) : tile.samples;
        const before = coverage(tile.ranges);
        let changed = false;
        for (const write of before ? joinTileWrites(writes) : writes) {
          if (!writeRecordingTile(packed, tile, write, sampleRate)) continue;
          changed = true;
        }
        if (!changed) return;
        tile.samples = packed;
        const frames = coverage(tile.ranges);
        writtenThrough = Math.max(writtenThrough, index * sampleRate + tile.ranges.at(-1)!.end);
        next.frames += frames - before;
        if (next.bytes !== undefined) next.bytes += tileBytes(tile) - previousBytes;
        tiles.put(tile);
        seconds.push(index);
      }));
      if (seconds.length) {
        tracks.put(next);
        const edges = await sealRecording(tracks, tiles, next, duration);
        // A contiguous take covers every frame up to its last write. Only
        // re-read the timeline when a hole opens behind the recording head.
        const missingFrames = Math.max(0, writtenThrough - next.frames);
        summary = { uri, sampleRate, frames: next.frames, sealed: !!edges, edges, seconds, duration, missingFrames };
      }
    }
  } catch (error) {
    try { transaction.abort(); } catch { /* The request may already have aborted the transaction. */ }
    await done.catch(() => {});
    throw error;
  }
  await done;
  // Keep metadata on the recording itself. A later cache clear should also
  // stick while this pass continues writing audio.
  if (summary) for (const packet of packets) packet.pass.track = undefined;
  return summary && { ...summary, uri: publicUri(uri), version: 4 as const };
}

export async function recordedCoverage(requested: string, latest = false): Promise<RecordingCoverage | undefined> {
  let uri = await resolveRecording(requested);
  const db = await openRecording();
  const store = db.transaction("tracks").objectStore("tracks");
  const { key, legacy } = await recordingLocation(store, uri, latest);
  uri = key;
  const [stored, compact]: (TrackRecording | undefined)[] = await Promise.all([result(store.get(uri)), result(store.get(opusUri(uri)))]);
  const raw = stored?.version === 4 && !stored.checkedGaps ? await recheckV4(db, uri) : stored;
  if (raw || compact) return { legacy, uri: requested, version: raw?.version ?? compact?.version ?? 1, frames: (raw?.frames ?? 0) + (compact?.frames ?? 0),
    sampleRate: compact?.sampleRate ?? raw?.sampleRate ?? legacySampleRate, sealed: hasVerifiedSeal(raw) || hasVerifiedSeal(compact) };
}

export async function readRecordedTiles(uri: string, first: number, last: number) {
  uri = await resolveRecording(uri);
  const db = await openRecording();
  const transaction = db.transaction(["tracks", "tiles"]);
  const tracks = transaction.objectStore("tracks");
  const tiles = transaction.objectStore("tiles");
  uri = await storageKey(tracks, uri);
  const compactUri = opusUri(uri);
  const [raw, compact, rawTiles, compactTiles] = await Promise.all([
    result<TrackRecording | undefined>(tracks.get(uri)),
    result<TrackRecording | undefined>(tracks.get(compactUri)),
    result<Tile[]>(tiles.getAll(tileRange(uri, first, last))),
    result<Tile[]>(tiles.getAll(tileRange(compactUri, first, last))),
  ]);
  const sampleRate = raw?.frames ? raw.sampleRate ?? legacySampleRate : compact?.sampleRate ?? legacySampleRate;
  const byIndex = new Map(rawTiles.map((tile) => [tile.index, tile]));
  if (sampleRate === opusSampleRate) for (const tile of compactTiles) byIndex.set(tile.index, tile);
  const version: RecordingVersion = raw?.version ?? compact?.version ?? 1;
  return { version, sampleRate, tiles: [...byIndex.values()] };
}

export async function readRecordedClip(context: AudioContext, uri: string, fromMs: number, toMs: number, current: () => boolean) {
  const { version, sampleRate, tiles } = await readRecordedTiles(uri, Math.floor(fromMs / 1000), Math.floor(toMs / 1000));
  if (!tiles.length || !current()) return;
  const first = Math.round(fromMs * sampleRate / 1000);
  const end = Math.round(toMs * sampleRate / 1000);
  if (end <= first) return;

  const parts = [];
  for (let index = Math.floor(first / sampleRate); index * sampleRate < end; index++) {
    const tile = tiles.find(candidate => candidate.index === index);
    const start = Math.max(0, first - index * sampleRate);
    const stop = Math.min(sampleRate, end - index * sampleRate);
    if (!tile || unrecordedRanges(tile.ranges, start, stop).length) return;
    parts.push({ tile, start, stop });
  }

  const buffer = context.createBuffer(channels, end - first, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  let at = 0;
  for (const { tile, start, stop } of parts) {
    const samples = tile.opus ? await decodeRecordingOpus({ ...tile.opus, bytes: (tile.samples as Uint8Array).slice() }, sampleRate) : tile.samples;
    if (!current()) return;
    for (let frame = start; frame < stop; frame++, at++) {
      if (samples instanceof Int16Array) {
        left[at] = samples[frame * channels] / 32_768;
        right[at] = samples[frame * channels + 1] / 32_768;
      } else {
        left[at] = pcm24(samples, frame * channels * pcm24Bytes) / 8_388_608;
        right[at] = pcm24(samples, (frame * channels + 1) * pcm24Bytes) / 8_388_608;
      }
    }
  }
  return { buffer, version };
}

export async function recordedTileBounds(uri: string) {
  uri = await resolveRecording(uri);
  const db = await openRecording();
  const tx = db.transaction(["tracks", "tiles"]);
  uri = await storageKey(tx.objectStore("tracks"), uri);
  const tiles = tx.objectStore("tiles");
  const ranges = [tileRange(uri), tileRange(opusUri(uri))];
  const edges = await Promise.all(ranges.flatMap((range) => [
    result(tiles.openKeyCursor(range)),
    result(tiles.openKeyCursor(range, "prev")),
  ]));
  const indices = edges.flatMap((edge) => edge ? [(edge.key as [string, number])[1]] : []);
  if (indices.length) return { first: Math.min(...indices), last: Math.max(...indices) };
}

async function deleteRecording(uri: string) {
  await withRecordingWrite(uri, async () => {
    const db = await openRecording();
    const transaction = db.transaction(["tiles", "tracks"], "readwrite");
    const done = complete(transaction);
    deleteRecordingEntries(transaction, uri);
    deleteRecordingEntries(transaction, v3Uri(uri));
    deleteRecordingEntries(transaction, upgradeUri(uri));
    await done;
  });
  for (const detail of forgetRecording(uri)) window.dispatchEvent(new CustomEvent(savedAudioCleared, { detail }));
}

function deleteRecordingEntries(transaction: IDBTransaction, uri: string) {
  transaction.objectStore("tiles").delete(tileRange(uri));
  transaction.objectStore("tiles").delete(tileRange(opusUri(uri)));
  transaction.objectStore("tracks").delete(uri);
  transaction.objectStore("tracks").delete(opusUri(uri));
}

export const savedAudioCleared = "lyssna-lyrics:saved-audio-cleared";
export const savedAudioUpdated = "lyssna-lyrics:saved-audio-updated";

async function trackRecords() {
  const db = await openRecording();
  return result<TrackRecording[]>(db.transaction("tracks").objectStore("tracks").getAll());
}

function recordingVersions(records: TrackRecording[]) {
  const versions = new Map<string, RecordingVersion>();
  for (const record of records) {
    if (record.version) versions.set(recordingUri(record.uri), record.version);
  }
  return versions;
}

// Labels live on the same records as the audio, so deleting a recording
// also removes its cache across PCM, Opus and upgraded timelines.
export async function clearRecordedSongDetails() {
  const db = await openRecording();
  const tx = db.transaction("tracks", "readwrite");
  const request = tx.objectStore("tracks").openCursor();
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) return;
    const record: TrackRecording = cursor.value;
    if (record.track) {
      delete record.track;
      cursor.update(record);
    }
    cursor.continue();
  };
  await complete(tx);
}

// Add searchable labels without touching audio tiles or the recording date.
export async function cacheRecordedSongs(songs: RecordedSongInfo[]) {
  const db = await openRecording();
  const tx = db.transaction("tracks", "readwrite");
  const store = tx.objectStore("tracks");
  for (const track of songs) {
    for (const key of [track.uri, opusUri(track.uri), v3Uri(track.uri), opusUri(v3Uri(track.uri)), upgradeUri(track.uri)]) {
      const read = store.get(key);
      read.onsuccess = () => {
        const record: TrackRecording | undefined = read.result;
        if (record && !record.track) store.put({ ...record, track });
      };
    }
  }
  await complete(tx);
}

export async function cacheRecordingCode(uri: string, isrc: string) {
  const db = await openRecording();
  const tx = db.transaction("tracks", "readwrite");
  const store = tx.objectStore("tracks");
  for (const key of [uri, opusUri(uri), v3Uri(uri), opusUri(v3Uri(uri)), upgradeUri(uri)]) {
    const read = store.get(key);
    read.onsuccess = () => {
      const record: TrackRecording | undefined = read.result;
      if (record && !record.isrc) store.put({ ...record, isrc });
    };
  }
  await complete(tx);
}

export async function listRecordedTracks(requireGapCheck = false) {
  const tracks = new Map<string, { key: string; bytes?: number; savedAt: number; version: RecordingVersion;
    track?: RecordedSongInfo; isrc?: string; duration?: number; coverage: RecordingCoverage }>();
  const records = await trackRecords();
  const versions = recordingVersions(records);
  // Sum storage across generations, but show progress only for the newest timeline.
  records.sort((a, b) => (a.version ?? 1) - (b.version ?? 1));
  for (const record of records) {
    if (!record.frames) continue;
    const key = publicUri(record.uri);
    const previous = tracks.get(key);
    const version = versions.get(recordingUri(record.uri)) ?? 1;
    const same = previous?.version === version ? previous : undefined;
    const legacy = version === 4 ? previous?.coverage.legacy ?? previous?.coverage : undefined;
    tracks.set(key, {
      key,
      bytes: record.bytes === undefined || (previous && previous.bytes === undefined)
        ? undefined : record.bytes + (previous?.bytes ?? 0),
      savedAt: Math.max(record.savedAt ?? 0, previous?.savedAt ?? 0),
      track: record.track ?? previous?.track,
      isrc: record.isrc ?? previous?.isrc,
      duration: record.duration || previous?.duration || record.track?.duration,
      coverage: { uri: key, version, legacy, frames: record.frames + (same?.coverage.frames ?? 0),
        sampleRate: record.sampleRate ?? legacySampleRate,
        sealed: (hasVerifiedSeal(record) && (!requireGapCheck || version !== 4 || !!record.checkedGaps)) || !!same?.coverage.sealed },
      version,
    });
  }
  return [...tracks.values()].sort((a, b) => b.savedAt - a.savedAt);
}

// Older recordings have coverage but no byte counts. Backfill once and
// commit the size alongside the record so future views only read metadata.
async function indexRecordingBytes(uri: string) {
  const db = await openRecording();
  const transaction = db.transaction(["tiles", "tracks"], "readwrite");
  const done = complete(transaction);
  let bytes = 0;
  const tracks = transaction.objectStore("tracks");
  const record = tracks.get(uri);
  record.onsuccess = () => {
    const track: TrackRecording | undefined = record.result;
    if (!track) return;
    if (track.bytes !== undefined) { bytes = track.bytes; return; }
    const request = transaction.objectStore("tiles").openCursor(tileRange(uri));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { tracks.put({ ...track, bytes }); return; }
      bytes += tileBytes(cursor.value);
      cursor.continue();
    };
  };
  await done;
  return bytes;
}

export async function savedAudioBytes() {
  const records = await trackRecords();
  let bytes = 0;
  for (const track of records) bytes += track.bytes ?? (track.frames ? await indexRecordingBytes(track.uri) : 0);
  return bytes;
}

export async function clearRecordedAudio() {
  const db = await openRecording();
  const transaction = db.transaction(["tiles", "tracks"], "readwrite");
  const done = complete(transaction);
  transaction.objectStore("tiles").clear();
  transaction.objectStore("tracks").clear();
  await done;
  forgetRecording();
  window.dispatchEvent(new Event(savedAudioCleared));
}

export async function clearV1RecordedAudio() {
  const db = await openRecording();
  const transaction = db.transaction(["tiles", "tracks"], "readwrite");
  const done = complete(transaction);
  let old: string[] = [];
  const request = transaction.objectStore("tracks").getAll() as IDBRequest<TrackRecording[]>;
  request.onsuccess = () => {
    const records = request.result;
    const versions = recordingVersions(records);
    const uris = new Set(records.map((record) => recordingUri(record.uri)));
    old = [...uris].filter((uri) => !versions.has(uri));
    for (const uri of old) deleteRecordingEntries(transaction, uri);
  };
  await done;
  for (const uri of old) {
    for (const detail of forgetRecording(uri)) window.dispatchEvent(new CustomEvent(savedAudioCleared, { detail }));
  }
}

export function createCapturedReplay(onSaved: (summary: RecordingUpdate) => void, onError: () => void, onAligned: ReportAlignment) {
  const pending: ReplayPacket[] = [];
  const removing = new Map<string, Promise<void>>();
  let resolving: string | undefined;
  let saving: Promise<void> | undefined;

  function flush() {
    if (saving) return saving;
    if (!pending.length) return Promise.resolve();
    saving = (async () => {
      while (pending.length) {
        // A pass has its own clock and gap probes, even within one song.
        let count = 1;
        while (count < 10 && pending[count]?.pass === pending[0].pass) count++;
        const packets = pending.splice(0, count);
        const requested = packets[0].uri;
        try {
          resolving = requested;
          const uri = await resolveRecording(requested, packets[0].duration);
          // Deletion can finish while an ISRC lookup is still in flight.
          if (!resolving) continue;
          resolving = undefined;
          const saved = await withRecordingWrite(uri, async () => {
            if (removing.has(uri)) return;
            const { key, legacy } = await latestLocation(uri);
            await alignReplayPass(key, packets, onAligned);
            if (removing.has(uri)) return;
            const saved = await savePackets(key, packets);
            if (saved && !saved.sealed) saved.legacy = legacy;
            return saved;
          });
          if (!saved || removing.has(uri)) continue;
          indexRecording({ key: uri, isrc: recordingCode(uri), coverage: saved, duration: saved.duration ?? packets[0].duration });
          onSaved({ ...saved, uri: requested });
          if (saved.seconds.length) window.dispatchEvent(new CustomEvent(savedAudioUpdated, { detail: saved }));
        } catch { onError(); }
      }
    })().catch(onError).finally(() => { saving = undefined; });
    return saving;
  }

  return {
    append(packet: ReplayPacket) {
      if (removing.has(recordingKey(packet.uri))) return;
      packet.pass.queuedAt ??= performance.now();
      pending.push(packet);
      if (pending.length >= 10) void flush();
    },
    flush,
    flushLive() {
      const first = pending[0];
      // Let a newly resumed pass collect a few batches for matching before committing its position.
      if (first && !first.pass.placement && pending[2]?.pass !== first.pass &&
        performance.now() - (first.pass.queuedAt ?? 0) < 300) return;
      void flush();
    },
    async read(uri: string, positionMs: number, duration: number, completeOnly = false) {
      await flush();
      return readRecording(uri, positionMs, duration, completeOnly);
    },
    missing: missingRecordingRanges,
    remove(uri: string, physical = false) {
      if (!physical) uri = recordingKey(uri);
      if (resolving && recordingKey(resolving) === uri) resolving = undefined;
      const existing = removing.get(uri);
      if (existing) return existing;
      // A deletion wins over queued packets for this track. Other songs can keep saving.
      for (let index = pending.length - 1; index >= 0; index--) {
        if (recordingKey(pending[index].uri) === uri) pending.splice(index, 1);
      }
      const deletion = deleteRecording(uri).finally(() => { removing.delete(uri); });
      removing.set(uri, deletion);
      return deletion;
    },
  };
}

async function readRecordingLayout(uri: string, duration: number) {
  uri = await resolveRecording(uri, duration);
  await recordedCoverage(uri, true);
  const db = await openRecording();
  const transaction = db.transaction(["tiles", "tracks"]);
  const tileStore = transaction.objectStore("tiles");
  const tracks = transaction.objectStore("tracks");
  uri = await storageKey(tracks, uri);
  const [rawTiles, encodedTiles, track]: [Tile[], Tile[], TrackRecording | undefined] = await Promise.all([
    result(tileStore.getAll(tileRange(uri))), result(tileStore.getAll(tileRange(opusUri(uri)))), result(tracks.get(uri)),
  ]);
  const sampleRate = track?.frames || !encodedTiles.length ? track?.sampleRate ?? legacySampleRate : opusSampleRate;
  const version: RecordingVersion = track?.version ?? (encodedTiles.length ? 3 : 1);
  const byIndex = new Map(rawTiles.map((tile) => [tile.index, tile]));
  if (sampleRate === opusSampleRate) for (const tile of encodedTiles) byIndex.set(tile.index, tile);
  if (byIndex.size === 0) return;
  const framesPerTile = sampleRate;
  const tiles = [...byIndex.values()];
  const bytesPerSample = tiles.some(({ samples }) => samples instanceof Uint8Array) ? pcm24Bytes : 2;
  const bytesPerFrame = channels * bytesPerSample;
  if (hasVerifiedSeal(track) && track?.duration) duration = track.duration;
  const total = Math.min(Math.ceil(duration * sampleRate / 1000), Math.floor((0xffffffff - 36) / bytesPerFrame));
  const { timeline, ranges, full } = recordingTimeline(tiles, framesPerTile, total, duration, uri.startsWith("v4:"));
  return { version, byIndex, sampleRate, bytesPerSample, bytesPerFrame, total, timeline, ranges, full };
}

function readTileTimings(store: IDBObjectStore, uri: string, visit?: (tile: Tile) => void) {
  return new Promise<TileTiming[]>((resolve, reject) => {
    const timings: TileTiming[] = [];
    const request = store.openCursor(tileRange(uri));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { resolve(timings); return; }
      const tile = cursor.value as Tile;
      visit?.(tile);
      const { index, ranges } = tile;
      timings.push({ index, ranges });
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

async function readRecordingTiming(uri: string, duration: number, signal?: AbortSignal, latest = false) {
  signal?.throwIfAborted();
  uri = await resolveRecording(uri, duration);
  await recordedCoverage(uri, true);
  const db = await openRecording();
  signal?.throwIfAborted();
  const transaction = db.transaction(["tiles", "tracks"]);
  const abort = () => {
    try { transaction.abort(); } catch { /* The transaction already finished. */ }
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const tileStore = transaction.objectStore("tiles");
    const tracks = transaction.objectStore("tracks");
    uri = await storageKey(tracks, uri, latest);
    const compactUri = opusUri(uri);
    const [raw, compact] = await Promise.all([
      result<TrackRecording | undefined>(tracks.get(uri)), result<TrackRecording | undefined>(tracks.get(compactUri)),
    ]);
    if (hasVerifiedSeal(raw) || hasVerifiedSeal(compact)) return { full: true } as const;
    const sampleRate = raw?.frames ? raw.sampleRate ?? legacySampleRate : compact?.sampleRate ?? raw?.sampleRate ?? legacySampleRate;
    // Scan one tile at a time and retain only timing ranges, never the audio buffers.
    const [rawTiles, encodedTiles] = await Promise.all([
      readTileTimings(tileStore, uri),
      sampleRate === opusSampleRate ? readTileTimings(tileStore, compactUri) : [],
    ]);
    const byIndex = new Map(rawTiles.map((tile) => [tile.index, tile]));
    for (const tile of encodedTiles) byIndex.set(tile.index, tile);
    if (!byIndex.size) return;
    const total = Math.ceil(duration * sampleRate / 1000);
    return { ...recordingTimeline([...byIndex.values()], sampleRate, total, duration, uri.startsWith("v4:")), total, sampleRate };
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

const endingLeadInMs = 3000;
export type RecordingGap = { start: number; end: number; seek: number; ending: boolean };

async function missingRecordingRanges(uri: string, duration: number, signal: AbortSignal): Promise<RecordingGap[]> {
  const layout = await readRecordingTiming(uri, duration, signal, true);
  if (!layout || layout.full) return [];
  const { timeline, total, sampleRate } = layout;
  const gaps = unrecordedRanges(timeline, 0, total);
  const significant = gaps.filter(({ start, end }) => (start > 0 && end < total) ||
    end - start > Math.round(sampleRate * (start === 0 ? v4HeadMs : v4TailMs) / 1000));
  const candidates = significant.length ? significant : gaps;
  return candidates.map(({ start, end }) => {
    const startMs = start * 1000 / sampleRate;
    // Replay the last three seconds for a missing ending. For larger gaps
    // keep a second of recorded audio ahead of the gap for alignment.
    const endMs = end * 1000 / sampleRate;
    const ending = duration - endMs <= endingLeadInMs;
    const seek = Math.min(startMs - 1000, duration - endingLeadInMs);
    return { start: startMs, end: endMs, ending, seek: Math.max(0, seek) };
  });
}

export async function isRecordingComplete(uri: string, duration: number, latest = false) {
  const coverage = await recordedCoverage(uri, latest);
  if (coverage?.sealed) return true;
  if (latest) return false;
  if (!coverage || !couldBeComplete(coverage.frames, duration, coverage.sampleRate)) return false;
  return (await readRecordingTiming(uri, duration, undefined, latest))?.full ?? false;
}

async function readRecording(uri: string, positionMs: number, duration: number, completeOnly: boolean, includeGaps = false): Promise<SavedRecording | undefined> {
  const layout = await readRecordingLayout(uri, duration);
  if (!layout) return;
  const { byIndex, sampleRate, bytesPerSample, bytesPerFrame, total, ranges, full } = layout;
  if (completeOnly && !full) return;
  const position = Math.round(positionMs * sampleRate / 1000);
  const distance = (range: Range) => Math.max(range.start - position, position - range.end, 0);
  const selected = full ? { start: 0, end: total }
    : includeGaps && ranges.length ? { start: ranges[0].start, end: ranges.at(-1)!.end }
    : ranges.filter(({ start, end }) => end - start >= sampleRate / 2)
      .sort((a, b) => distance(a) - distance(b) || (b.end - b.start) - (a.end - a.start))[0];
  if (!selected) return;

  const { start, end } = selected;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const framesPerTile = sampleRate;
  for (let index = Math.floor(start / framesPerTile); index * framesPerTile < end; index++) {
    const first = Math.max(0, start - index * framesPerTile);
    const last = Math.min(framesPerTile, end - index * framesPerTile);
    const tile = byIndex.get(index);
    const samples = tile?.samples;
    if (samples instanceof Uint8Array) {
      const pcm = tile?.opus ? await decodeRecordingOpus({ ...tile.opus, bytes: samples.slice() }, framesPerTile) : samples;
      chunks.push(pcm.slice(first * bytesPerFrame, last * bytesPerFrame));
    } else if (samples) {
      const old = samples.slice(first * channels, last * channels);
      chunks.push(bytesPerSample === pcm24Bytes ? packPcm24(old) : new Uint8Array(old.buffer));
    } else {
      chunks.push(new Uint8Array((last - first) * bytesPerFrame));
    }
  }
  if (layout.version !== 4) repairRecordingClicks(chunks, sampleRate, bytesPerSample);
  return {
    version: layout.version,
    blob: new Blob([pcmWavHeader(end - start, sampleRate, bytesPerSample, channels), ...chunks], { type: "audio/wav" }),
    startMs: start * 1000 / sampleRate,
    endMs: end * 1000 / sampleRate,
    full,
  };
}

export function readStoredRecording(uri: string, duration = Infinity) {
  return readRecording(uri, 0, duration > 0 ? duration : Infinity, false, true);
}
