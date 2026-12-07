import { recordedTileBounds } from "./captured-replay";
import { readRecordedSpectrumTile } from "./recorded-spectrum";
import { LIVE_COLUMNS, LIVE_ROWS, LIVE_TILE_MS } from "./spectrum-storage";
import { colourIndex, storedPaletteTable } from "./spectrum-palette";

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
  const levels = new Uint16Array(width * rows);
  let drawn = false;
  for (let index = first; index <= last; index++) {
    const tile = await readRecordedSpectrumTile(uri, index, undefined, columnsPerTile);
    if (!tile) continue;
    drawn = true;
    const offset = tile.index * columnsPerTile - start;
    for (let column = 0; column < columnsPerTile; column++) {
      if (!tile.filled[column]) continue;
      const x = Math.floor((offset + column) * width / columns);
      for (let row = 0; row < rows; row++) {
        const pixel = row * width + x;
        levels[pixel] = Math.max(levels[pixel], tile.levels[row * columnsPerTile + column]);
      }
    }
  }
  if (!drawn) throw new Error("Could not draw the saved audio.");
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
