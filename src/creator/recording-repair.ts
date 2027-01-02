import { requestResult } from "../indexed-db";
import type { RecordingPass, ReplayPacket } from "./captured-replay";
import { pcm24, pcm24Bytes } from "./pcm24";
import { minimumShoulderMs, recordingProbeMs, recordingSearchMs, seekSettlingMs } from "./recording-alignment";
import {
  agrees, collectProbes, compareEvidence, endOf, exactRests, pendingGaps, replayRests, shoulderMatcher, stereoShoulder, stitchEdge,
  type GapCheck, type RepairEvidence,
} from "./recording-probes";
import { tileRange, type RecordingTile as Tile } from "./recording-store";
import { channels } from "./recording-tiles";
import { mergeRanges, unrecordedRanges, v4HeadMs, v4TailMs, type Range } from "./recording-timeline";

// Capture alignment jitters by a few frames between retries. Edge anchors
// use a stable coarse boundary so two independent takes cover the same span.
const recoveryEdgeGridMs = 20;

// A full probe step can skip the only distinct onset between silence and
// a dropout. Try overlapping windows close to the gap first on either side.
function* shoulderSteps(probe: number, rate: number, span: number) {
  const limit = span - probe;
  const visited = new Set<number>();
  for (const ms of [minimumShoulderMs, 20, recordingProbeMs / 2]) {
    const step = Math.round(rate * ms / 1000);
    if (step > 0 && step <= limit && !visited.has(step)) {
      visited.add(step);
      yield step;
    }
  }
  for (let step = probe; step <= limit; step += probe) {
    if (visited.has(step)) continue;
    visited.add(step);
    yield step;
  }
  // The farthest window is often the only one left when the nearer edge
  // is damaged. It need not line up with a whole-probe multiple.
  if (limit > 0 && !visited.has(limit)) yield limit;
}

function readTiles(store: IDBObjectStore, key: string, start: number, end: number, rate: number) {
  return requestResult<Tile[]>(store.getAll(tileRange(key, Math.floor(start / rate), Math.floor((end - 1) / rate))));
}

// IDB returns private buffers. A contiguous slice of one tile needs no
// copying. For a cross-tile window, reject any missing or encoded frames.
function stereoRange(tiles: Tile[], start: number, end: number, rate: number) {
  let bytes: Uint8Array | undefined;
  let cursor = start;
  for (const tile of tiles) {
    const base = tile.index * rate;
    if (base >= end || base + rate <= start) continue;
    if (!(tile.samples instanceof Uint8Array) || tile.opus) return;
    for (const range of tile.ranges) {
      const from = Math.max(base + range.start, start), to = Math.min(base + range.end, end);
      if (to <= from) continue;
      if (from !== cursor) return;
      const chunk = tile.samples.subarray((from - base) * 6, (to - base) * 6);
      if (from === start && to === end) return chunk;
      bytes ??= new Uint8Array((end - start) * 6);
      bytes.set(chunk, (from - start) * 6);
      cursor = to;
    }
  }
  if (cursor === end) return bytes;
}

async function pcmRange(store: IDBObjectStore, key: string, start: number, end: number, rate: number) {
  return stereoRange(await readTiles(store, key, start, end, rate), start, end, rate);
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
    const tile = await requestResult<Tile | undefined>(store.get([key, index]));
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

async function reopen(store: IDBObjectStore, key: string, rate: number, start: number, end: number, seconds: number[]) {
  if (start >= end) return;
  for (let index = Math.floor(start / rate); index * rate < end; index++) {
    const tile = await requestResult<Tile>(store.get([key, index]));
    const base = index * rate;
    const cut = { start: start - base, end: end - base };
    tile.ranges = tile.ranges.flatMap(range => unrecordedRanges([cut], range.start, range.end));
    store.put(tile);
    seconds.push(index);
  }
}

function limitWrites(packets: ReplayPacket[], boundary: number) {
  while (packets.length && packets.at(-1)!.startFrame >= boundary) packets.pop();
  const last = packets.at(-1);
  if (last && endOf(last) > boundary) {
    packets[packets.length - 1] = { ...last, samples: last.samples.subarray(0, (boundary - last.startFrame) * channels) };
  }
}

// Copy only probe lists reached by this batch. The PCM and the rest of
// the gap list stay shared. A failed write must be able to replay the batch.
function stageChecks(head: GapCheck | null, through: number) {
  let tail: GapCheck | undefined;
  for (let step = head; step && through > step.leftStart; step = step.next) {
    const copy: GapCheck = { ...step, probes: step.probes.slice() };
    if (tail) tail.next = copy;
    else head = copy;
    tail = copy;
  }
  return head;
}

export async function inspectGap(store: IDBObjectStore, key: string, rate: number, duration: number,
  pass: RecordingPass, packets: ReplayPacket[], seconds: number[], evidence: RepairEvidence[],
  layout: (verify?: boolean) => Promise<Range[]>) {
  const total = Math.ceil(rate * duration / 1000);
  const probe = Math.round(rate * recordingProbeMs / 1000);
  const radius = Math.round(rate * recordingSearchMs / 1000);
  const recovery = pass.recovery;
  const target = recovery?.target;
  let checked: GapCheck | undefined;
  let needsSecondPass = false;
  let openingMute = false;
  let unmatched = false;
  const wide = !!recovery?.reachMs;
  let neighbors: Tile[] | undefined;
  const last = endOf(packets[packets.length - 1]);
  let pending: GapCheck | null | undefined = pass.check === undefined
    ? pendingGaps(await layout(), packets[0].startFrame, probe, radius, total, rate, recovery?.reachMs)
    : stageChecks(pass.check, last + radius);
  if (pass.check === undefined && (pending || target)) pass.report?.("recording-probe-plan", {
    firstFrame: packets[0].startFrame, lastFrame: last, sampleRate: rate, reachMs: recovery?.reachMs,
    targetMs: target?.startMs, seekMs: target?.seekMs, gapStart: pending?.start, gapEnd: pending?.end,
    leftStart: pending?.leftStart, leftBoundary: pending?.leftBoundary, rightEnd: pending?.rightEnd,
    rightBoundary: pending?.rightBoundary, islands: pending?.islands?.length ?? 0, nextGap: pending?.nextGap,
    history: evidence.length,
  });
  if (!pending) return;
  let offsetMs = pass.placement?.offsetMs ?? 0;
  let history: RepairEvidence[] | undefined;

  // Collect before trimming writes or waiting for a longer right shoulder.
  // This batch can already contain the next gap's only left shoulder.
  for (let step: GapCheck | null = pending; step && last > step.leftStart - radius; step = step.next)
    collectProbes(step, packets, radius);
  const fills: ReplayPacket[] = [];
  let removed = 0;
  let current: GapCheck | null = pending;
  while (current && last > current.leftStart - radius) {
    const check: GapCheck = current;
    current = check.next;
    if (!wide && (check.end - check.start > radius || check.start - check.leftStart < probe || check.rightEnd - check.end < probe)) {
      // Preserve ordinary writes outside the correlation search.
      if (last >= Math.min(check.rightEnd, check.end + probe)) {
        pending = current;
        await verifyExactRest(check);
      }
      continue;
    }
    // A later hole may lack the two shoulders needed for verification.
    // Do not extend this batch's ordinary writes into that hole.
    if (check.nextGap !== undefined && check.next?.start !== check.nextGap) limitWrites(packets, check.nextGap);
    // Never let an interrupted or unverified take write through a gap.
    for (let i = packets.length - 1; i >= 0; i--) {
      const packet = packets[i];
      if (packet.startFrame >= check.end || endOf(packet) <= check.start) continue;
      // A replay packet can cross both a hole and the end of the saved
      // section. Keep its right side for the ordinary overlap checks.
      if (check.nextGap === undefined && endOf(packet) > check.rightEnd) {
        packets[i] = { ...packet, startFrame: check.end,
          samples: packet.samples.subarray((check.end - packet.startFrame) * channels) };
      } else packets.splice(i, 1);
    }
    const ready = check.waitFor ?? check.end + probe + radius;
    if (!(wide && check.closed) && last < Math.min(ready, check.nextGap ?? Infinity, total - Math.round(rate * v4TailMs / 1000))) continue;
    pending = current;
    const started = pass.report ? performance.now() : undefined;
    const repaired = await repair(check);
    removed += repaired;
    if (started !== undefined) pass.report?.("recording-probe-result", {
      startFrame: check.start, endFrame: check.end, samplesFrom: check.probes[0]?.startFrame,
      samplesThrough: check.probes.length ? endOf(check.probes.at(-1)!) : undefined,
      readyFrame: ready, waitFor: check.waitFor, waiting: pending === check, closed: !!check.closed,
      packets: check.probes.length, islands: check.islands?.length ?? 0, removed: repaired,
      targetChecked: checked === check, needsSecondPass, unmatched, elapsedMs: performance.now() - started,
    });
    // A shifted section changes the next gap's coordinates. Re-read it
    // before inspecting more audio instead of carrying stale boundaries.
    if (pending === undefined || pending === check) break;
  }
  if (fills.length) {
    packets.push(...fills);
    packets.sort((a, b) => a.startFrame - b.startFrame);
  }
  // Publish the new position, probes and confirmations with the tiles.
  return { removed, commit() {
    pass.check = pending;
    if (target && checked && !target.checked) {
      target.checked = {
        startMs: checked.start * 1000 / rate, endMs: checked.end * 1000 / rate,
        needsSecondPass, openingMute, unmatched,
      };
      pass.report?.("recording-survey-checked", {
        ...target.checked,
        islands: checked.islands?.length ?? 0, throughMs: last * 1000 / rate,
      });
    }
    if (pass.placement) pass.placement.offsetMs = offsetMs;
    if (history) {
      evidence.length = 0;
      evidence.push(...history);
    }
  } };

  // Require identical bounds on another aligned pass and exact
  // stereo agreement with real signal on both sides.
  async function verifyExactRest(check: GapCheck) {
    const rests = exactRests(check);
    if (!rests) return;
    const start = Math.max(check.leftStart, check.start - probe, check.probes[0].startFrame);
    const end = Math.min(check.rightEnd, check.end + probe);
    // A positive seek can consume the first millisecond of an
    // eight-millisecond opening. Keep the full opposite shoulder.
    if (check.start - start < Math.round(rate * (minimumShoulderMs - 1) / 1000) ||
        (end - check.end < probe && check.start - start < probe)) return;
    const tiles = await readTiles(store, key, start, end, rate);
    const left = stereoRange(tiles, start, check.start, rate);
    const right = stereoRange(tiles, check.end, end, rate);
    if (!left?.some(Boolean) || !right?.some(Boolean)) return;
    if (!agrees(check, left, start, check.start) || !agrees(check, right, check.end, end)) return;
    // The mono alignment can cancel opposite stereo channels.
    if ((pass.placement?.correlation ?? 0) < .93) {
      const full = check.start - start === probe;
      const base = full ? start : check.end;
      const match = shoulderMatcher(check, probe, radius, rate);
      if (match(full ? left : right, 0, base - check.probes[0].startFrame) !== 0) return;
    }
    if (check.islands) for (const island of check.islands) {
      const saved = stereoRange(tiles, island.start, island.end, rate);
      if (!saved || !agrees(check, saved, island.start, island.end)) return;
    }
    for (const rest of rests) fills.push({ ...rest, suspect: false });
  }

  async function repair(check: GapCheck) {
    const first = check.probes[0]?.startFrame;
    if (first === undefined || first > check.start - probe || endOf(check.probes.at(-1)!) < check.end + probe) {
      pass.report?.("recording-probe-short", {
        first, requiredFrom: check.start - probe, requiredThrough: check.end + probe,
        through: check.probes.length ? endOf(check.probes.at(-1)!) : undefined, nextGap: check.nextGap,
      });
      return 0;
    }
    // An earlier repair may have reopened part of this shoulder. Its
    // replacement is still queued, so use only untouched saved audio.
    const prior = fills.at(-1);
    if (prior && endOf(prior) > check.leftStart) {
      check.leftStart = endOf(prior);
      if (check.start - check.leftStart < probe) {
        pass.report?.("recording-probe-overlap", {
          startFrame: check.start, requiredFrom: check.start - probe, priorEnd: check.leftStart,
        });
        return 0;
      }
    }
    // Both immediate shoulders and any islands share a single IDB read.
    if (!neighbors?.length || neighbors[0].index * rate > check.start - probe ||
        (neighbors.at(-1)!.index + 1) * rate < check.end + probe) {
      neighbors = await readTiles(store, key, check.start - probe, check.end + probe, rate);
    }
    const tiles = neighbors;
    const left = stereoRange(tiles, check.start - probe, check.start, rate);
    const right = stereoRange(tiles, check.end, check.end + probe, rate);
    // A wider recovery can replace an unverified edge up to the start or
    // end of its saved section. Ordinary repairs still require both shoulders.
    if (!wide && (!left || !right)) return 0;
    const match = shoulderMatcher(check, probe, radius, rate);
    const lastFresh = endOf(check.probes.at(-1)!);
    let after = right ? match(right, 0, check.end - first) : undefined;
    let join = check.end;
    let extended: Uint8Array | undefined;
    const minSpan = probe + Math.round(rate * minimumShoulderMs / 1000);
    const rightSection = check.rightEnd - check.end;
    // A closed probe run ends at a dropout in this take. Search only the
    // saved windows that its remaining contiguous prefix can reach.
    let rightSpan = wide && check.closed
      ? Math.min(rightSection, Math.max(0, lastFresh - check.end + radius))
      : rightSection;
    if (after === undefined && rightSection >= (wide ? probe : minSpan)) {
      const rightReady = Math.min(check.rightEnd + radius, check.nextGap ?? Infinity, total - Math.round(rate * v4TailMs / 1000));
      if (lastFresh < rightReady && !(wide && check.closed)) {
        // Give a wide pass the usual nearby windows first. Only wait for
        // the full survey if those windows also fail to locate a join.
        const nearReady = check.end + 9 * probe + radius;
        if (!wide || lastFresh < nearReady) {
          check.waitFor = wide ? Math.min(nearReady, rightReady) : rightReady;
          pending = check;
          return 0;
        }
        rightSpan = 9 * probe;
      }
      if (rightSpan >= probe) {
        const readEnd = check.end + rightSpan;
        extended = stereoRange(tiles, check.end, readEnd, rate) ??
          await pcmRange(store, key, check.end, readEnd, rate);
        if (extended) for (const i of shoulderSteps(probe, rate, rightSpan)) {
          after = match(extended, i, check.end + i - first);
          if (after === undefined) continue;
          join = check.end + i + Math.floor(probe / 2);
          break;
        }
      }
      if (after === undefined && wide && !check.closed && lastFresh < rightReady) {
        check.waitFor = rightReady;
        pending = check;
        return 0;
      }
    }
    let before = left ? match(left, 0, check.start - probe - first) : undefined;
    let fillStart = check.start;
    // Search toward the section start when the edge beside the gap is
    // damaged. A wider pass uses every frame its take can reach.
    const leftStart = wide ? Math.max(check.leftStart, first - radius) : check.leftStart;
    const leftSection = check.start - leftStart;
    let earlier: Uint8Array | undefined;
    if (before === undefined && (after !== undefined || wide) && leftSection >= (wide ? probe : minSpan)) {
      earlier = stereoRange(tiles, leftStart, check.start, rate) ??
        await pcmRange(store, key, leftStart, check.start, rate);
      if (earlier) for (const step of shoulderSteps(probe, rate, leftSection)) {
        const end = check.start - step;
        if (!wide && end - probe + radius < first) break;
        before = match(earlier, end - probe - leftStart, end - probe - first);
        if (before === undefined) continue;
        const from = end - Math.floor(probe / 2);
        if (!agrees(check, earlier.subarray((from - leftStart) * 6), from + before, check.start + before)) fillStart = from;
        break;
      }
    }
    const leftFound = before !== undefined, rightFound = after !== undefined;
    let anchor: "start" | "end" | "settled" | undefined;
    const edgeGrid = Math.round(rate * recoveryEdgeGridMs / 1000);
    if (wide && before === undefined && after !== undefined && check.leftStart === check.leftBoundary) {
      // The take agrees with a reliable end window. Anchor its coverage
      // start to a stable boundary, even when capture began a little late.
      const coveredStart = first - after;
      const startGrid = Math.min(edgeGrid, Math.max(1, check.start - check.leftBoundary));
      const startBoundary = check.leftBoundary +
        Math.max(1, Math.ceil(Math.max(0, coveredStart - check.leftBoundary) / startGrid)) * startGrid;
      if (coveredStart <= startBoundary && startBoundary <= check.start) {
        before = after;
        fillStart = startBoundary;
        anchor = "start";
      }
    }
    if (wide && after === undefined && before !== undefined && check.rightEnd === check.rightBoundary) {
      const coveredEnd = lastFresh - before;
      if (coveredEnd >= check.end) {
        // Mirror the starting strategy at the end of a saved section.
        const endGrid = Math.min(edgeGrid, Math.max(1, check.rightBoundary - check.end));
        const endBoundary = check.rightBoundary -
          Math.max(1, Math.ceil(Math.max(0, check.rightBoundary - coveredEnd) / endGrid)) * endGrid;
        if (endBoundary >= check.end) {
          after = before;
          join = endBoundary;
          anchor = "end";
        }
      }
    }
    if (wide && after === undefined && anchor !== "end" && !check.closed &&
        lastFresh < Math.min(check.rightEnd + radius, check.nextGap ?? Infinity, total - Math.round(rate * v4TailMs / 1000))) {
      pending = check;
      return 0;
    }
    // A completed comparison (including a miss) releases this seek only
    // after commit. Earlier gaps in the same take cannot release it.
    if (target && check.start <= Math.round(target.startMs * rate / 1000) &&
        check.end >= Math.round(target.endMs * rate / 1000)) checked = check;
    pass.report?.("recording-probe-matches", {
      startFrame: check.start, endFrame: check.end, first, lastFresh, leftSection, rightSection,
      leftSaved: !!left, rightSaved: !!right, leftFound, rightFound, before, after, fillStart, join,
      anchor: anchor ?? "both", radius, probe, offsetMs, wide, target: checked === check,
    });
    if (before === undefined || after === undefined || Math.abs(after - before) > radius) {
      if (checked === check) unmatched = true;
      pass.report?.("recording-gap-unmatched", {
        startMs: check.start * 1000 / rate, endMs: check.end * 1000 / rate,
        leftMatched: leftFound, rightMatched: rightFound,
        leftOffsetMs: before === undefined ? null : before * 1000 / rate,
        rightOffsetMs: after === undefined ? null : after * 1000 / rate,
        leadMs: (check.start - first) * 1000 / rate, trailMs: (endOf(check.probes.at(-1)!) - check.end) * 1000 / rate,
        strategy: wide ? "wide" : "ordinary", reachMs: recovery?.reachMs,
      });
      return 0;
    }
    const minimum = Math.ceil(rate * minimumShoulderMs / 1000);
    let keptLeft = 0, keptRight = 0;
    let rests = replayRests(check, fillStart + before, join + after, probe);
    const wideReplace = wide && (before !== after || fillStart !== check.start || join !== check.end || !!check.islands);
    // A zero seek can put a mute in the proposed opening, far from the
    // hole. Keep the saved prefix only if a real stereo join exists after
    // the mute. The final insert and both full probes must still be clean.
    const muteEnd = rests && fillStart + rests.at(-1)!;
    const settled = first - before + Math.ceil(rate * seekSettlingMs / 1000);
    if (before === after && check.start - fillStart >= minimum &&
        (muteEnd === undefined || (anchor === "start" && muteEnd + probe <= check.start))) {
      const from = Math.max(fillStart, muteEnd ?? fillStart);
      const saved = earlier && from >= leftStart ? earlier.subarray((from - leftStart) * channels * pcm24Bytes) :
        stereoRange(tiles, from, check.start, rate) ?? await pcmRange(store, key, from, check.start, rate);
      if (saved) {
        const exact = stitchEdge(check, saved, from + before, check.start + before, minimum, "left");
        const clear = muteEnd === undefined ? from : muteEnd + probe;
        if (exact && from + exact >= clear) keptLeft = from + exact - fillStart;
        // Look between the coarse windows after playback has settled.
        // Require the same offset as the match on the far side.
        if (anchor === "start" && !keptLeft && (rests || fillStart < settled)) {
          const earliest = Math.max(settled, clear);
          const limit = Math.min(check.start - probe, earliest + 2 * radius);
          for (let start = Math.ceil(earliest / edgeGrid) * edgeGrid; start <= limit; start += edgeGrid) {
            const offset = start - from;
            const bytes = saved.subarray(offset * channels * pcm24Bytes);
            if (!stereoShoulder(check, bytes, start + before, start + before + probe)) continue;
            if (match(saved, offset, start - first) !== before) continue;
            keptLeft = start + Math.floor(probe / 2) - fillStart;
            anchor = "settled";
            break;
          }
        }
        if (keptLeft) {
          fillStart += keptLeft;
          if (rests) rests = replayRests(check, fillStart + before, join + after, probe);
        }
      }
    }
    if (rests && wideReplace) {
      const restEnd = fillStart + rests.at(-1)!;
      const early = anchor === "start" && check.leftBoundary <= Math.round(rate * v4HeadMs / 1000) &&
        restEnd <= settled && restEnd + probe <= check.start;
      if (checked === check) openingMute = early;
      pass.report?.("recording-gap-rest-unverified", {
        startMs: check.start * 1000 / rate, endMs: check.end * 1000 / rate,
        firstRestFrame: fillStart + rests[0], lastRestEndFrame: restEnd, offsetFrames: before,
        sampleRate: rate, openingMute: early,
        strategy: wide ? "wide" : "ordinary", reachMs: recovery?.reachMs, anchor: anchor ?? "both",
      });
      return 0;
    }
    let verifyRest = false;
    if (rests) {
      if (!left || !right) return 0;
      if (before !== after || join !== check.end || fillStart !== check.start) return 0;
      const width = check.end - check.start;
      verifyRest = !!check.islands || rests.length !== 2 || Math.abs(rests[0]) > 1 || Math.abs(rests[1] - width) > 1;
      // A rest that crosses a boundary must also agree with the saved
      // shoulder. Never overwrite a conflicting edge with silence.
      if (verifyRest) {
        const start = check.start + before;
        if (rests[0] < 0 && (rests[0] < -probe || !agrees(check, left, start - probe, start))) return 0;
        const end = rests.at(-1)!;
        if (end > width && (end > width + probe || !agrees(check, right, start + width, start + width + probe))) return 0;
      }
    }
    const islands = check.islands;
    if (islands && before !== after) {
      pass.report?.("recording-island-offset-conflict", {
        startMs: check.start * 1000 / rate, endMs: check.end * 1000 / rate,
        leftOffsetFrames: before, rightOffsetFrames: after, islands: islands.length,
      });
      return 0;
    }
    // Confirm the stored layout from the audio tiles before moving or
    // replacing any saved samples, even when the timing index is present.
    const timeline = await layout(after !== before || !!check.islands || join !== check.end ||
      fillStart !== check.start || !!keptLeft);
    const index = timeline.findIndex(range => range.start === check.end);
    const part = timeline[index];
    if (!part || timeline[index - 1 - (islands?.length ?? 0)]?.end !== check.start) return 0;
    if (extended && agrees(check, extended, check.end + after, join + after)) join = check.end;
    if (part.end - join < Math.abs(after - before)) return 0;
    const damagedIslands: Range[] = [];
    if (islands) {
      for (let i = 0; i < islands.length; i++) {
        const { start, end } = islands[i];
        const saved = timeline[index - islands.length + i];
        if (saved.start !== start || saved.end !== end) return 0;
        const bytes = stereoRange(tiles, start, end, rate);
        if (!bytes) return 0;
        if (!agrees(check, bytes, start + before, end + before)) damagedIslands.push(saved);
      }
    }
    // Also keep the saved right edge of a sample-exact stereo overlap.
    if (!rests && before === after && join - check.end >= minimum) {
      const saved = extended && extended.length >= (join - check.end) * channels * pcm24Bytes ? extended :
        stereoRange(tiles, check.end, join, rate) ?? await pcmRange(store, key, check.end, join, rate);
      if (saved) keptRight = stitchEdge(check, saved, check.end + after, join + after, minimum, "right");
      join -= keptRight;
    }
    const interior = damagedIslands.reduce((sum, item) => sum + item.end - item.start, 0);
    const fillEnd = join + after - before;
    // Two retries of the same opening can land on adjacent grid lines.
    // If this take starts earlier, keep the saved prefix and verify the
    // entire prior proposal. Never shorten a verified shoulder or a rest.
    const openingGrid = anchor === "start" && !keptLeft && !keptRight && !rests && !islands &&
      check.leftBoundary <= Math.round(rate * v4HeadMs / 1000) && fillEnd === check.end &&
      check.start - fillStart >= probe ? edgeGrid : undefined;
    const proposedStart = fillStart;
    if (openingGrid && check.start - fillStart >= probe + openingGrid &&
        (history ?? evidence).some(prior => prior.key === key && prior.start === check.start &&
          prior.end === check.end && prior.placement !== pass.placement && prior.openingGrid === openingGrid &&
          prior.patchStart === fillStart + openingGrid && prior.patchStart + prior.frames === fillEnd)) {
      fillStart += openingGrid;
    }
    const replaced = check.start - fillStart + join - check.end + interior;
    if (verifyRest && !replaced && islands && !before && rests?.length === 2 * (islands.length + 1) &&
        exactRests(check)?.length === islands.length + 1 &&
        agrees(check, left!, check.start - probe, check.start) && agrees(check, right!, check.end, check.end + probe)) {
      // All rest boundaries, both shoulders and the audio between them
      // already agreed exactly on a second independent take.
      verifyRest = false;
    }
    const needsConfirmation = !!(verifyRest || replaced || keptLeft || keptRight);
    if (needsConfirmation) {
      if (verifyRest && replaced) return 0;
      // Even when both edges shrink all the way to the gap, require a
      // second independent take across the insert and the new joins.
      const from = fillStart + before - (verifyRest ? probe : keptLeft ? minimum : 0);
      const to = fillEnd + before + (verifyRest ? probe : keptRight ? minimum : 0);
      if (fillEnd <= fillStart || from < first || to > endOf(check.probes.at(-1)!)) return 0;
      const result = compareEvidence(history ??= evidence.slice(), key, pass, check, from, to, from - before,
        verifyRest ? rests : undefined, openingGrid);
      if (result !== "confirmed") {
        if (checked === check && result === "first") needsSecondPass = true;
        pass.report?.("recording-gap-confirming", {
          startMs: check.start * 1000 / rate, endMs: check.end * 1000 / rate,
          strategy: wide ? "wide" : "ordinary", reachMs: recovery?.reachMs, anchor: anchor ?? "both",
          islands: islands?.length ?? 0, confirmationFrames: to - from, replacedMs: replaced * 1000 / rate,
          keptLeft, keptRight, offsetFrames: before, proposedStart, fillStart,
        });
        return 0;
      }
    }
    if (replaced) {
      // Reopen only the matched interval, in the same transaction as its replacement.
      neighbors = undefined;
      await reopen(store, key, rate, fillStart, check.start, seconds);
      for (const { start, end } of damagedIslands) await reopen(store, key, rate, start, end, seconds);
      await reopen(store, key, rate, check.end, join, seconds);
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
      await shiftSection(store, key, rate, { start: join, end: part.end }, after - before, fillStart, seconds);
    pass.report?.("recording-gap-aligned", {
      startMs: check.start * 1000 / rate, endMs: check.end * 1000 / rate,
      shiftMs: (after - before) * 1000 / rate, removedFrames: removed, replacedMs: replaced * 1000 / rate,
      keptLeft, keptRight, proposedStart, fillStart,
      strategy: wide ? "wide" : "ordinary", reachMs: recovery?.reachMs, anchor: anchor ?? "both",
    });
    // Re-anchor this pass to the left shoulder, then fill from the uninterrupted take.
    offsetMs -= before * 1000 / rate;
    for (const packet of packets) packet.startFrame -= before;
    if (after || before) {
      if (check.nextGap !== undefined) limitWrites(packets, check.nextGap + Math.min(0, after - before));
      pending = undefined;
    }
    if (fillEnd > fillStart) {
      for (const packet of check.probes) {
        const original = packet.startFrame - before;
        const start = Math.max(fillStart, original);
        const end = Math.min(fillEnd, original + packet.samples.length / channels);
        if (end > start) fills.push({ ...packet, suspect: false, confirmed: needsConfirmation, startFrame: start,
          samples: packet.samples.subarray((start - original) * channels, (end - original) * channels) });
      }
    }
    return removed + replaced;
  }
}
