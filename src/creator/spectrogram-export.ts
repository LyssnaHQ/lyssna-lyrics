import { readLocalJson } from "../local-storage";
import { recordedTileBounds } from "./captured-replay";
import { readRecordedSpectrumTile } from "./recorded-spectrum";
import { LIVE_COLUMNS, LIVE_ROWS, LIVE_TILE_MS } from "./spectrum-storage";
import { storedPaletteTable } from "./spectrum-palette";
import { audioGainCenter, displayPalette, displayRows, paintSpectrum, pitchScaleKey, volumeScaleKey } from "./spectrum-display";

export async function exportSpectrogram(uri: string) {
  const bounds = await recordedTileBounds(uri);
  if (!bounds) throw new Error("No saved audio for this track.");
  const first = Math.floor(bounds.first * 1000 / LIVE_TILE_MS);
  const last = Math.floor(bounds.last * 1000 / LIVE_TILE_MS);
  const count = last - first + 1;
  const columnsPerTile = Math.min(LIVE_COLUMNS, Math.ceil(16_384 / count));
  const rows = LIVE_ROWS;
  const columns = count * columnsPerTile;
  const start = first * columnsPerTile;
  const width = Math.min(columns, 16_384);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = rows;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Couldn’t create the spectrogram image.");
  const painter = createExportPainter(context, columns, columnsPerTile);
  let drawn = false;
  for (let index = first; index <= last; index++) {
    const tile = await readRecordedSpectrumTile(uri, index, undefined, columnsPerTile);
    if (!tile) continue;
    drawn = true;
    painter.append(tile.index * columnsPerTile - start, tile.levels);
  }
  if (!drawn) throw new Error("Could not draw the saved audio.");
  painter.finish();
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Couldn’t encode the spectrogram image.")), "image/png");
  });
}

function createExportPainter(context: CanvasRenderingContext2D, columns: number, columnsPerTile: number) {
  const { width, height: rows } = context.canvas;
  const saved = (key: string) => {
    try { return readLocalJson(key); }
    catch { return null; }
  };
  const gain = saved("lyssna.ttml-spectrum-gain");
  const colors = displayPalette(storedPaletteTable(), Number.isFinite(gain) && gain > 0 ? gain : audioGainCenter,
    saved(volumeScaleKey) === "linear" ? "linear" : "log");
  const mapping = displayRows(rows, false, saved(pitchScaleKey) === "linear" ? "linear" : "log");

  // Accumulate a bounded strip before painting. At the width limit,
  // adjacent tiles can contribute to the same column, even across gaps.
  const strip = LIVE_COLUMNS;
  const image = context.createImageData(strip, rows);
  const pixels = new Uint32Array(image.data.buffer);
  const levels = columns === width && columnsPerTile === strip ? undefined : new Uint16Array(strip * rows);
  const positions = new Uint16Array(columnsPerTile);
  let left = 0;
  const flush = (data: Uint16Array | undefined = levels) => {
    if (data) paintSpectrum(pixels, data, strip, colors, mapping);
    else pixels.fill(colors[0]);
    context.putImageData(image, left, 0);
    left += strip;
    levels?.fill(0);
  };

  // The recording worker leaves unmeasured samples zeroed.
  function append(offset: number, samples: Uint16Array) {
    if (!levels) {
      while (left < offset) flush();
      return flush(samples);
    }
    for (let column = 0; column < columnsPerTile; column++) {
      positions[column] = Math.floor((offset + column) * width / columns);
    }
    // Keep each row contiguous when reducing columns to their peaks.
    for (let from = 0; from < columnsPerTile;) {
      while (positions[from] >= left + strip) flush();
      let until = from + 1;
      while (until < columnsPerTile && positions[until] < left + strip) until++;
      for (let row = 0; row < rows; row++) {
        const output = row * strip - left;
        const input = row * columnsPerTile;
        for (let column = from; column < until; column++) {
          const pixel = output + positions[column];
          levels[pixel] = Math.max(levels[pixel], samples[input + column]);
        }
      }
      from = until;
    }
  }

  return { append, finish() { while (left < width) flush(); } };
}
