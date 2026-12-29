// Kawarp's eight diagonal blurs separate into identical horizontal and
// vertical filters. Include the resize from either video sample grid.
// The original path still handles covers and arbitrary input sizes.
export const BLUR_SIZE = 128;
export const BLUR_PASSES = 8;
const HALF = BLUR_SIZE / 2;
const RADIUS = BLUR_PASSES * (BLUR_PASSES + 1) / 2;

// Each lookup texel holds two bilinear reads, covering four samples.
// A blur reaches 1 + 2 + ... + 8 pixels in each direction. Resizing
// can add one neighbor on either side. Mirror the second half in GLSL.
// Map each source dimension to [first table row, number of rows].
// The shader uses the same 44-row height and 19-row loop bound.
export const FILTER_ROWS = { 72: [0, 11], 96: [11, 14], 128: [25, 19] };
export const FILTER_HEIGHT = 44;

// Start at the output pixel and distribute its contribution backwards
// through the half-texel offsets. Clamp at every pass, even near a corner.
// Only the left half needs computing. Its furthest tap is 63 + 36,
// so only the left edge can clip.
function weights(row, current, next) {
    current.fill(0);
    current[row] = 1;
    let radius = 0;
    for (let i = BLUR_PASSES - 1; i >= 0; i--) {
        next.fill(0);
        for (let x = row > radius ? row - radius : 0; x <= row + radius; x++) {
            const q = current[x] * 0.25;
            const left = x - i;
            const right = x + i;
            if (left <= 0) {
                next[0] += q * 2;
            } else {
                next[left - 1] += q;
                next[left] += q;
            }
            next[right] += q;
            next[right + 1] += q;
        }
        radius += i + 1;
        const previous = current;
        current = next;
        next = previous;
    }
    return current;
}

export function videoFilter() {
    const { floor, max } = Math;
    const table = new Float32Array(FILTER_HEIGHT * HALF * 4);
    const a = new Float32Array(BLUR_SIZE);
    const b = new Float32Array(BLUR_SIZE);
    const row = new Float32Array(BLUR_SIZE + 1);
    for (let y = 0; y < HALF; y++) {
        const taps = weights(y, a, b);
        for (const size of [72, 96, 128]) {
            row.fill(0);
            for (let i = max(0, y - RADIUS); i <= y + RADIUS; i++) {
                const u = (i + 0.5) * size / BLUR_SIZE - 0.5;
                const x = floor(u);
                const fraction = u - x;
                row[max(0, x)] += taps[i] * (1 - fraction);
                row[x + 1] += taps[i] * fraction;
            }
            // Pair adjacent texels. Interpolation at b / (a + b) with
            // weight a + b gives the two contributions in one read.
            const start = FILTER_ROWS[size][0] * HALF + y;
            let x = 0;
            while (x < size && !row[x]) x++;
            for (let pair = 0; x < size; pair++, x += 2) {
                const sum = row[x] + row[x + 1];
                if (!sum) break;
                const slot = 4 * (start + (pair >> 1) * HALF) + (pair % 2) * 2;
                table[slot] = (x + 0.5 + row[x + 1] / sum) / size;
                table[slot + 1] = sum;
            }
        }
    }
    return table;
}
