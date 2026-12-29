// Adapted from @kawarp/core 1.4.0 by Better Lyrics. See LICENSE.
// A quad for small draws and a 64 x 64 grid for the full-size warp.
// Two coordinate units per cell keep half-cell offsets exact in bytes.
const GRID = 64; // vertex.glsl divides by twice this value.
export const GRID_VERTICES = 2 * GRID * (GRID + 2);
export function positions(grid) {
    const data = new Uint8Array(grid ? 8 + GRID_VERTICES * 2 : 8);
    data.set([0, 0, 128, 0, 0, 128, 128, 128]);
    if (!grid) return data;
    let offset = 8;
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
