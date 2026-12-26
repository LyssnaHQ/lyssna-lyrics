import { memo, useLayoutEffect, useRef } from "react";
import { displayRows, paintSpectrum, type Scale } from "./spectrum-display";

// putImageData copies pixels synchronously. All tiles in this view can
// reuse one staging buffer, even while the live recording is changing.
export function createTilePainter(voice: boolean, scale?: Scale) {
  let image: ImageData | undefined;
  let pixels: Uint32Array;
  let mapping: ReturnType<typeof displayRows> | undefined;
  return (context: CanvasRenderingContext2D, data: Uint16Array, colors: Uint32Array) => {
    const { width, height } = context.canvas;
    if (!image || image.height !== height || image.width !== width) {
      if (scale && mapping?.length !== height) mapping = displayRows(height, voice, scale);
      image = context.createImageData(width, height);
      pixels = new Uint32Array(image.data.buffer);
    }
    paintSpectrum(pixels, data, width, colors, mapping);
    context.putImageData(image, 0, 0);
  };
}

export const SpectrumTile = memo(function SpectrumTile({
  data,
  columns,
  rows,
  left,
  width,
  colors,
  paint,
  revision,
}: {
  data: Uint16Array;
  columns: number;
  rows: number;
  left: number;
  width: number;
  colors: Uint32Array;
  paint: ReturnType<typeof createTilePainter>;
  revision?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (context) paint(context, data, colors);
  }, [data, columns, rows, colors, paint, revision]);
  return (
    <canvas
      ref={canvas}
      className="ttml-spectrum-tile"
      width={columns}
      height={rows}
      style={{ left, width }}
    />
  );
});
