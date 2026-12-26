import { useEffect, useMemo, useState } from "react";
import { pitchBands } from "./audio";
import type { CreatorEnvironmentValue } from "./environment";
import type { useLiveSpectrum } from "./live-spectrum";
import { LIVE_TILE_MS } from "./spectrum-storage";
import type { TimingSpectrumTile } from "./spectrum-timing";

const AUDIO_TILE_MS = 1250;
const TILE_CACHE_BYTES = 32 * 1024 * 1024;
const DETAIL = [2048, 1024, 512, 256];
const ROWS = 384;
const SPOTIFY_DETAIL = 512;

// FFT window length limits time resolution. At extreme zoom avoid
// recalculating near-identical columns, especially for voice mode.
function audioColumns(width: number, voice: boolean) {
  const columns = DETAIL.findLast(value => value >= width) ?? DETAIL[0];
  return voice ? Math.min(512, columns) : columns;
}

const tiles = new Map<string, Uint16Array>();
let tileBytes = 0;
let tileRevision = 0;
function keep(key: string, data: Uint16Array) {
  tileBytes -= tiles.get(key)?.byteLength ?? 0;
  tiles.delete(key);
  tiles.set(key, data);
  tileRevision++;
  tileBytes += data.byteLength;
  while (tileBytes > TILE_CACHE_BYTES) {
    const oldest = tiles.keys().next().value!;
    tileBytes -= tiles.get(oldest)!.byteLength;
    tiles.delete(oldest);
  }
}

export function useSpectrumTiles({
  uri, spectrumKey, spectrogram, pitch, voice, live, duration, scroll, width, pixelRatio, zoom,
}: {
  uri: string;
  spectrumKey: string;
  spectrogram: CreatorEnvironmentValue["spectrogram"];
  pitch: boolean;
  voice: boolean;
  live?: ReturnType<typeof useLiveSpectrum>;
  duration: number;
  scroll: number;
  width: number;
  pixelRatio: number;
  zoom: number;
}) {
  const [, setLoaded] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const rows = pitch ? pitchBands : ROWS;
  const [requests] = useState(() => new Map<number, { controller: AbortController; columns: number }>());
  useEffect(() => () => {
    for (const { controller } of requests.values()) controller.abort();
    requests.clear();
  }, [uri, spectrumKey, requests]);

  const tileMs = live || pitch ? LIVE_TILE_MS : AUDIO_TILE_MS;
  const tilePx = (tileMs / 1000) * zoom;
  const detail = pitch || live ? SPOTIFY_DETAIL : audioColumns(tilePx * pixelRatio, voice);
  const failureKey = `${spectrumKey}|${uri}`;
  const tileCount = Math.ceil(duration / tileMs);
  const firstTile = Math.max(0, Math.floor(scroll / tilePx) - 1);
  const lastTile = Math.min(
    tileCount - 1,
    Math.ceil((scroll + width) / tilePx) + 1,
  );

  // A pan within the same tile range only moves the plot. The shared
  // cache can change when another Creator window loads or evicts a tile.
  const liveTiles = live?.tiles;
  const revision = live?.revision ?? tileRevision;
  const ready = !!width;
  const visible = useMemo(() => {
    const visible: TimingSpectrumTile[] = [];
    for (let index = firstTile; ready && index <= lastTile; index++) {
      if (liveTiles) {
        const captured = liveTiles.get(index);
        if (captured) visible.push(captured);
        continue;
      }
      const prefix = `${failureKey}|${index}|`;
      let data = tiles.get(prefix + detail);
      let columns = detail;
      if (!data && !pitch)
        for (const other of DETAIL) {
          if (other === detail) continue;
          const fallback = tiles.get(prefix + other);
          if (fallback) {
            data = fallback;
            columns = other;
            break;
          }
        }
      if (data) visible.push({ index, data, columns, rows });
    }
    return visible;
  }, [firstTile, lastTile, ready, liveTiles, revision, failureKey, detail, pitch, rows]);

  const loadLiveTiles = live?.load;
  useEffect(() => {
    if (loadLiveTiles && width) return loadLiveTiles(firstTile, lastTile);
  }, [loadLiveTiles, firstTile, lastTile, width]);
  useEffect(() => {
    if (loadLiveTiles || !width || failed === failureKey) return;
    // The source effect clears all previous requests on track or mode
    // changes. While panning, only the range and resolution can change.
    for (const [index, { controller, columns }] of requests) {
      if (index >= firstTile && index <= lastTile && columns === detail) continue;
      controller.abort();
      requests.delete(index);
    }
    for (let index = firstTile; index <= lastTile; index++) {
      if (requests.has(index)) continue;
      const key = `${failureKey}|${index}|${detail}`;
      if (tiles.has(key)) continue;
      const request = new AbortController();
      requests.set(index, { controller: request, columns: detail });
      spectrogram(uri, index * tileMs, (index + 1) * tileMs, detail, rows, request.signal, voice)
        .then((data) => {
          if (!request.signal.aborted && data.length === detail * rows) {
            keep(key, data);
            setLoaded((count) => count + 1);
          }
        })
        .catch(() => { if (!request.signal.aborted) setFailed(failureKey); })
        .finally(() => { if (requests.get(index)?.controller === request) requests.delete(index); });
    }
  }, [uri, firstTile, lastTile, detail, rows, width, failed, failureKey, spectrogram, loadLiveTiles, tileMs, voice, requests]);

  return { visible, tileMs, tilePx, failed: failed === failureKey };
}
