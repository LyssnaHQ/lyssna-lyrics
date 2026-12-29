// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// One triangle for the small warp. Offscreen passes keep their quad
// so that video resizing uses the same interpolation on both halves.
// The large warp still uses a 64 x 64 grid.
// Two coordinate units per cell keep half-cell offsets exact in bytes.
const GRID = 64; // vertex.glsl divides by twice this value.
// The triangle and quad share (0, 0) at vertex two.
export const QUAD_START = 2;
export const GRID_START = QUAD_START + 4;
export const GRID_VERTICES = 2 * GRID * (GRID + 2);
export function positions(grid) {
    let offset = GRID_START * 2;
    const data = new Uint8Array(grid ? offset + GRID_VERTICES * 2 : offset);
    // (2, 0), (0, 2), (0, 0) cover the viewport without an internal
    // diagonal, avoiding duplicate work in pixel groups along it.
    data.set([255, 0, 0, 255, 0, 0, 128, 0, 0, 128, 128, 128]);
    if (!grid) return data;
    // Alternate direction so adjacent strips meet at the same corner.
    // Stagger alternate rows and clip the extra column at each edge.
    for (let y = 0; y < GRID; y++) {
        const reverse = y % 2;
        for (let i = 0; i < 2 * (GRID + 2); i++) {
            const x = reverse ? GRID * 2 + 2 - i : i - 1;
            data[offset++] = Math.max(0, Math.min(2 * GRID, x));
            data[offset++] = 2 * (y + i % 2);
        }
    }
    return data;
}

// Smaller draws evaluate the warp directly in the fragment shader.
export const needsGrid = (width, height) => width * height >= 256 * 192;
