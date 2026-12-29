import { useEffect, useMemo } from "react";
import { ignoreFailure } from "../ignore-failure";
import { listen } from "../listen";
import { spectrumBars, VISUALISER_BARS } from "../lyssna/visualiser-frame";
import { recordedAudioSaved } from "./spotify-capture";
import { recordedTileBounds, savedAudioCleared, type RecordingUpdate } from "./captured-replay";
import { readRecordedSpectrumTile } from "./recorded-spectrum";
import { AMPLITUDE_COLUMN, LIVE_TILE_MS, liveFormats, liveSpectrumCleared, readLiveTile, type LiveTile } from "./spectrum-storage";
import { spotifySongUri } from "../spotify-song";

interface TileRequest {
  index: number;
  tile?: LiveTile;
  controller?: AbortController;
}

interface Reader {
  request?: TileRequest;
}

// Keep one tile per active visualiser. Windows playing the same part of
// a track can use the same pending read and the same decoded spectrum.
const tracks = new Map<string, ReturnType<typeof openTrack>>();

function openTrack(uri: string) {
  const readers = new Set<Reader>();
  let recording: Promise<boolean> | undefined;
  let legacy: ReturnType<typeof liveFormats> | undefined;

  function clear(event: Event) {
    const track = (event as CustomEvent<string | undefined>).detail;
    if (track && track !== uri) return;
    recording = legacy = undefined;
    for (const reader of readers) detach(reader);
  }

  function savedAudio(event: Event) {
    const update = (event as CustomEvent<RecordingUpdate>).detail;
    if (update.uri !== uri) return;
    recording = Promise.resolve(true);
    for (const reader of readers) {
      const index = reader.request?.index;
      if (!update.seconds || update.seconds.some(second => Math.floor(second * 1000 / LIVE_TILE_MS) === index))
        detach(reader);
    }
  }

  const unsubscribe = [
    listen(window, liveSpectrumCleared, clear),
    listen(window, savedAudioCleared, clear),
    listen(window, recordedAudioSaved, savedAudio),
  ];

  function release(reader: Reader) {
    detach(reader);
    readers.delete(reader);
    if (readers.size) return;
    for (const remove of unsubscribe) remove();
    tracks.delete(uri);
  }

  function current(index: number) {
    for (const { request } of readers) if (request?.index === index) return request;
  }

  // A seek or close in one window must not interrupt another reader.
  function detach(reader: Reader) {
    const previous = reader.request;
    reader.request = undefined;
    if (previous?.controller && current(previous.index) !== previous) previous.controller.abort();
  }

  async function requestTile(reader: Reader, index: number) {
    detach(reader);
    const existing = current(index);
    const request: TileRequest = existing ?? { index };
    reader.request = request;
    if (existing) return;

    // Avoid keeping a decoder worker alive with empty five-second tiles.
    const available = await (recording ??= recordedTileBounds(uri).then(Boolean, () => true));
    if (current(index) !== request) return;
    if (available) {
      const controller = request.controller = new AbortController();
      request.tile = await readRecordedSpectrumTile(uri, index, controller.signal, 100, 128).catch(ignoreFailure);
      request.controller = undefined;
    }
    if (request.tile || current(index) !== request) return;
    const sources = await (legacy ??= liveFormats(uri));
    if (current(index) === request) request.tile = await readLiveTile(uri, index, sources);
  }

  return { readers, release, requestTile };
}

function savedSpectrum(uri: string) {
  let reader: Reader | undefined;
  let track: ReturnType<typeof openTrack> | undefined;
  let lastColumn: number | undefined;
  let bars: Uint8Array | undefined;

  function subscribe() {
    const active: Reader = {};
    reader = active;
    return () => {
      track?.release(active);
      track = reader = undefined;
    };
  }

  function sample(position: number) {
    if (!reader) return;
    // A live capture or Spotify analysis can supply every frame.
    // Subscribe to storage only if a frame needs the saved recording.
    if (!track) {
      track = tracks.get(uri) ?? openTrack(uri);
      tracks.set(uri, track);
      track.readers.add(reader);
    }
    const index = Math.floor(position / LIVE_TILE_MS);
    const saved = reader.request;
    if (saved?.index !== index) {
      void track.requestTile(reader, index).catch(ignoreFailure);
      lastColumn = undefined;
      return;
    }
    const { tile } = saved;
    if (!tile) return;
    const columns = tile.filled.length;
    const column = Math.floor((position % LIVE_TILE_MS) * columns / LIVE_TILE_MS);
    if (column === lastColumn) return bars;
    const format = tile.filled[column];
    if (!format) return;
    // Recorded columns can span several display frames. Keep their bars
    // separate from the estimates drawn in gaps between recordings.
    bars ??= new Uint8Array(VISUALISER_BARS);
    spectrumBars(bars, tile.levels, columns, column, !!(format & AMPLITUDE_COLUMN));
    lastColumn = column;
    return bars;
  }

  return { subscribe, sample };
}

export function useSavedSpectrum(trackId: string) {
  const source = useMemo(() => savedSpectrum(spotifySongUri(trackId)), [trackId]);
  useEffect(source.subscribe, [source]);
  return source.sample;
}
