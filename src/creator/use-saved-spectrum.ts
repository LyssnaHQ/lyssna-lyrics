import { ignoreFailure } from "../ignore-failure";
import { useEffect, useMemo } from "react";
import { spectrumBars, VISUALISER_BARS } from "../lyssna/visualiser-frame";
import { recordedAudioSaved } from "./spotify-capture";
import { recordedTileBounds, savedAudioCleared, type RecordingUpdate } from "./captured-replay";
import { readRecordedSpectrumTile } from "./recorded-spectrum";
import { AMPLITUDE_COLUMN, LIVE_TILE_MS, liveSpectrumCleared, readLiveTiles, type LiveTile } from "./spectrum-storage";
import { spotifySongUri } from "../spotify-song";

interface TileRequest {
  index: number;
  tile?: LiveTile;
  column?: number;
}

// Own just the current five-second tile. A seek or recording edit can
// replace it while IndexedDB or the decoder is still working.
function savedSpectrum(uri: string) {
  let recording: Promise<boolean> | undefined;
  let saved: TileRequest | undefined;
  let bars: Uint8Array | undefined;

  function subscribe() {
    const clear = (event: Event) => {
      const track = (event as CustomEvent<string | undefined>).detail;
      if (!track || track === uri) recording = saved = undefined;
    };
    const savedAudio = (event: Event) => {
      const update = (event as CustomEvent<RecordingUpdate>).detail;
      if (update.uri !== uri) return;
      recording = Promise.resolve(true);
      if (saved && (!update.seconds || update.seconds.some(second => Math.floor(second * 1000 / LIVE_TILE_MS) === saved?.index)))
        saved = undefined;
    };
    window.addEventListener(liveSpectrumCleared, clear);
    window.addEventListener(savedAudioCleared, clear);
    window.addEventListener(recordedAudioSaved, savedAudio);
    return () => {
      recording = saved = undefined;
      window.removeEventListener(liveSpectrumCleared, clear);
      window.removeEventListener(savedAudioCleared, clear);
      window.removeEventListener(recordedAudioSaved, savedAudio);
    };
  }

  function requestTile(index: number) {
    const request: TileRequest = { index };
    saved = request;
    // Avoid keeping a decoder worker alive with empty five-second tiles.
    recording ??= recordedTileBounds(uri).then(Boolean, () => true);
    void recording.then(async available => {
      if (saved !== request) return;
      if (available) request.tile = await readRecordedSpectrumTile(uri, index, undefined, 100, 128).catch(ignoreFailure);
      if (!request.tile && saved === request) request.tile = (await readLiveTiles(uri, index, index))[0];
    }).catch(ignoreFailure);
  }

  function sample(position: number) {
    const index = Math.floor(position / LIVE_TILE_MS);
    if (saved?.index !== index) return requestTile(index);
    const { tile } = saved;
    if (!tile) return;
    const columns = tile.filled.length;
    const column = Math.floor((position % LIVE_TILE_MS) * columns / LIVE_TILE_MS);
    if (column === saved.column) return bars;
    const format = tile.filled[column];
    if (!format) return;
    // Recorded columns can span several display frames. Keep their bars
    // separate from the estimates drawn in gaps between recordings.
    bars ??= new Uint8Array(VISUALISER_BARS);
    spectrumBars(bars, tile.levels, columns, column, !!(format & AMPLITUDE_COLUMN));
    saved.column = column;
    return bars;
  }

  return { subscribe, sample };
}

export function useSavedSpectrum(trackId: string) {
  const source = useMemo(() => savedSpectrum(spotifySongUri(trackId)), [trackId]);
  useEffect(source.subscribe, [source]);
  return source.sample;
}
