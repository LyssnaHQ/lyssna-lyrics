import { recordedTileBounds } from "./captured-replay";
import { readRecordedSpectrumTile } from "./recorded-spectrum";
import { LIVE_COLUMNS, LIVE_ROWS, LIVE_TILE_MS, readLiveTiles, type LiveTile } from "./spectrum-storage";
import { colourIndex, storedPaletteTable } from "./spectrum-palette";

export async function exportSpectrogram(uri: string, source: "audio" | "legacy") {
  const saved = source === "legacy" ? await readLiveTiles(uri, 0, Number.MAX_SAFE_INTEGER) : [];
  const bounds = source === "audio" ? await recordedTileBounds(uri) : undefined;
  const first = bounds ? Math.floor(bounds.first * 1000 / LIVE_TILE_MS) : saved[0]?.index;
  const last = bounds ? Math.floor(bounds.last * 1000 / LIVE_TILE_MS) : saved.at(-1)?.index;
  if (first === undefined || last === undefined) throw new Error("No saved audio or spectrogram for this track.");
  const count = last - first + 1;
  const columnsPerTile = source === "audio"
    ? Math.min(LIVE_COLUMNS, Math.ceil(16_384 / count))
    : saved.reduce((max, tile) => Math.max(max, tile.filled.length), 0);
  const rows = source === "audio" ? LIVE_ROWS : saved.reduce((max, tile) => Math.max(max, tile.levels.length / tile.filled.length), 0);
  const columns = count * columnsPerTile;
  const start = first * columnsPerTile;
  const width = Math.min(columns, 16_384);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = rows;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Couldn’t create the spectrogram image.");
  const levels = new Uint16Array(width * rows);
  function drawTile(tile: LiveTile) {
    const tileColumns = tile.filled.length;
    const tileRows = tile.levels.length / tileColumns;
    const offset = tile.index * columnsPerTile - start;
    for (let column = 0; column < columnsPerTile; column++) {
      const source = Math.floor(column * tileColumns / columnsPerTile);
      if (!tile.filled[source]) continue;
      const x = Math.floor((offset + column) * width / columns);
      for (let row = 0; row < rows; row++) {
        const pixel = row * width + x;
        const sourceRow = Math.floor(row * tileRows / rows);
        levels[pixel] = Math.max(levels[pixel], tile.levels[sourceRow * tileColumns + source]);
      }
    }
  }
  if (source === "audio") {
    let drawn = false;
    for (let index = first; index <= last; index++) {
      const tile = await readRecordedSpectrumTile(uri, index, undefined, columnsPerTile);
      if (tile) { drawTile(tile); drawn = true; }
    }
    if (!drawn) throw new Error("Could not draw the saved audio.");
  } else saved.forEach(drawTile);
  const image = context.createImageData(width, rows);
  const pixels = new Uint32Array(image.data.buffer);
  const palette = new Uint32Array(storedPaletteTable().buffer);
  for (let pixel = 0; pixel < pixels.length; pixel++) {
    pixels[pixel] = palette[colourIndex(levels[pixel], 2)];
  }
  context.putImageData(image, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Couldn’t encode the spectrogram image.")), "image/png");
  });
}
