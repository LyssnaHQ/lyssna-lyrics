// Spotify supplies a separate initialization segment and ordered, clear
// ISO BMFF media fragments for the selected AVC profile. Keep sample views
// in the worker so looping a scene doesn't copy or reassemble the video.
interface Box {
  type: string;
  start: number;
  data: DataView<ArrayBuffer>;
}

function invalid(): never {
  throw new Error("Invalid fragmented AVC video.");
}

function uint64(view: DataView, offset: number) {
  const value = Number(view.getBigUint64(offset));
  return Number.isSafeInteger(value) ? value : invalid();
}

function* boxes(view: DataView<ArrayBuffer>, start = 0): Generator<Box> {
  for (let at = start; at < view.byteLength;) {
    const size = view.getUint32(at);
    const header = size === 1 ? 16 : 8;
    const length = size === 1 ? uint64(view, at + 8) : size || view.byteLength - at;
    if (length < header || length > view.byteLength - at) invalid();
    const type = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at + 4, 4));
    const data = new DataView(view.buffer, view.byteOffset + at + header, length - header);
    yield { type, start: view.byteOffset + at, data };
    at += length;
  }
}

function child(box: Box, name: string, offset = 0) {
  for (const item of boxes(box.data, offset)) if (item.type === name) return item;
}

function required(box: Box, name: string) {
  return child(box, name) ?? invalid();
}

function timescale(header: Box) {
  const view = header.data;
  return view.getUint32(view.getUint8(0) === 1 ? 20 : 12) || invalid();
}

// DASH streams may trim an initial decode delay or begin with an empty edit.
// Durations use the movie clock, but the media start uses the track clock.
function editOffset(movie: Box, track: Box, scale: number) {
  const edits = child(track, "edts");
  const list = edits && child(edits, "elst")?.data;
  if (!list) return 0;
  const wide = list.getUint8(0) === 1;
  const count = list.getUint32(4);
  let delay = 0;
  for (let i = 0; i < count; i++) {
    const at = 8 + i * (wide ? 20 : 12);
    const mediaTime = wide ? Number(list.getBigInt64(at + 8)) : list.getInt32(at + 4);
    if (mediaTime !== -1) return delay - mediaTime;
    const duration = wide ? uint64(list, at) : list.getUint32(at);
    delay += duration * scale / timescale(required(movie, "mvhd"));
  }
  return 0;
}

function trackInfo(movie: Box) {
  for (const track of boxes(movie.data)) {
    if (track.type !== "trak") continue;
    const media = required(track, "mdia");
    if (required(media, "hdlr").data.getUint32(8) !== 0x76696465) continue; // vide
    const table = required(required(media, "minf"), "stbl");
    const descriptions = required(table, "stsd");
    for (const sample of boxes(descriptions.data, 8)) {
      if (sample.type !== "avc1" && sample.type !== "avc3") continue;
      const config = child(sample, "avcC", 78)?.data ?? invalid();
      const tkhd = required(track, "tkhd").data;
      const id = tkhd.getUint32(tkhd.getUint8(0) === 1 ? 20 : 12);
      const scale = timescale(required(media, "mdhd"));
      const offset = editOffset(movie, track, scale);
      return { id, scale, offset, description: new Uint8Array(config.buffer, config.byteOffset, config.byteLength) };
    }
  }
  return invalid();
}

interface Defaults {
  duration: number;
  size: number;
  flags: number;
}

interface Sample {
  data: Uint8Array<ArrayBuffer>;
  timestamp: number;
  duration: number;
  key: boolean;
}

function trackFragment(group: Box, movieBase: number, implicitBase: number, partStart: number,
  defaults: Map<number, Defaults>) {
  const header = required(group, "tfhd").data;
  const options = header.getUint32(0);
  const id = header.getUint32(4);
  const base = options & 1 ? uint64(header, 8) - partStart :
    options & 0x020000 ? movieBase : implicitBase;
  let field = 8 + (options & 1 ? 8 : 0) + (options & 2 ? 4 : 0);
  const readDefault = (flag: number, fallback = 0) => {
    if (!(options & flag)) return fallback;
    const value = header.getUint32(field);
    field += 4;
    return value;
  };
  const fallback = defaults.get(id);
  const duration = readDefault(8, fallback?.duration);
  const size = readDefault(16, fallback?.size);
  const flags = readDefault(32, fallback?.flags);
  const clock = child(group, "tfdt")?.data;
  const start = clock && (clock.getUint8(0) === 1 ? uint64(clock, 4) : clock.getUint32(4));
  return { id, base, duration, size, flags, start };
}

interface Clock {
  id: number;
  scale: number;
  offset: number;
  time: number;
}

// Each run can override the fragment defaults. Bound every sample by its
// media payload before creating the zero-copy view.
function* samples(group: Box, fragment: ReturnType<typeof trackFragment>,
  payloads: DataView<ArrayBuffer>[], clock: Clock): Generator<Sample, number> {
  const { base, id, duration, size, flags, start } = fragment;
  if (id === clock.id && start !== undefined) clock.time = start;
  let offset = base;
  for (const { type, data } of boxes(group.data)) {
    if (type !== "trun") continue;
    const fields = data.getUint32(0);
    const count = data.getUint32(4);
    let at = 8;
    if (fields & 1) {
      offset = base + data.getInt32(at);
      at += 4;
    }
    const firstFlags = fields & 4 ? data.getUint32(at) : flags;
    if (fields & 4) at += 4;
    const payload = payloads.find(view => offset >= view.byteOffset && offset < view.byteOffset + view.byteLength);
    if (count && !payload) invalid();
    const end = payload ? payload.byteOffset + payload.byteLength : offset;
    for (let n = 0; n < count; n++) {
      const ticks = fields & 0x100 ? data.getUint32(at) : duration;
      if (fields & 0x100) at += 4;
      const length = fields & 0x200 ? data.getUint32(at) : size;
      if (fields & 0x200) at += 4;
      const sampleFlags = fields & 0x400 ? data.getUint32(at) : n ? flags : firstFlags;
      if (fields & 0x400) at += 4;
      let composition = 0;
      if (fields & 0x800) {
        composition = data.getUint8(0) === 1 ? data.getInt32(at) : data.getUint32(at);
        at += 4;
      }
      if (!length || length > end - offset) invalid();
      if (id === clock.id) {
        yield {
          data: new Uint8Array(data.buffer, offset, length),
          timestamp: (clock.time + composition + clock.offset) / clock.scale,
          duration: ticks / clock.scale,
          key: !(sampleFlags & 0x10000),
        };
        clock.time += ticks;
      }
      offset += length;
    }
  }
  return offset;
}

export function avcStream(parts: ArrayBuffer[]) {
  const movie = Array.from(boxes(new DataView(parts[0]))).find(box => box.type === "moov") ?? invalid();
  const track = trackInfo(movie);
  const defaults = new Map<number, Defaults>();
  for (const { type, data } of boxes(required(movie, "mvex").data)) {
    if (type === "trex") defaults.set(data.getUint32(4), {
      duration: data.getUint32(12), size: data.getUint32(16), flags: data.getUint32(20),
    });
  }

  function* packets(): Generator<Sample> {
    let partStart = parts[0].byteLength;
    const clock = { ...track, time: 0 };
    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      const top = Array.from(boxes(new DataView(part)));
      const payloads = top.filter(box => box.type === "mdat").map(box => box.data);
      for (const fragment of top) {
        if (fragment.type !== "moof") continue;
        let implicitBase = fragment.start;
        for (const group of boxes(fragment.data)) {
          if (group.type !== "traf") continue;
          const info = trackFragment(group, fragment.start, implicitBase, partStart, defaults);
          implicitBase = yield* samples(group, info, payloads, clock);
        }
      }
      partStart += part.byteLength;
    }
  }
  return { description: track.description, packets };
}
