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
// First row for each source dimension. The shader reads up to
// 11, 14 and 19 rows respectively, stopping earlier near the edges.
export const FILTER_ROWS = { 72: 0, 96: 11, 128: 25 };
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

// Pair adjacent samples starting at the first input touched by the
// blur. One bilinear read at b / (a + b) restores both contributions.
function pairTaps(table, y, size, row) {
    const { floor, max } = Math;
    let x = max(0, floor((y - RADIUS + 0.5) * size / BLUR_SIZE - 0.5));
    const start = FILTER_ROWS[size] * HALF + y;
    for (let pair = 0; x < size; pair++, x += 2) {
        const sum = row[x] + row[x + 1];
        if (!sum) break;
        const slot = 4 * (start + (pair >> 1) * HALF) + (pair % 2) * 2;
        table[slot] = (x + 0.5 + row[x + 1] / sum) / size;
        table[slot + 1] = sum;
    }
}

function resize(table, taps, y, size, row) {
    row.fill(0);
    for (let i = Math.max(0, y - RADIUS); i <= y + RADIUS; i++) {
        // Shift the input coordinate by one to get a nonnegative
        // right index. Clamp its left neighbor at the first texel.
        const u = (i + 0.5) * size / BLUR_SIZE + 0.5;
        const right = u | 0;
        const fraction = u - right;
        row[right ? right - 1 : 0] += taps[i] * (1 - fraction);
        row[right] += taps[i] * fraction;
    }
    pairTaps(table, y, size, row);
}

export function videoFilter() {
    const table = new Float32Array(FILTER_HEIGHT * HALF * 4);
    const a = new Float32Array(BLUR_SIZE);
    const b = new Float32Array(BLUR_SIZE);
    const row = new Float32Array(BLUR_SIZE);
    let taps;
    for (let y = 0; y < HALF; y++) {
        if (y <= RADIUS) taps = weights(y, a, b);
        else {
            // Beyond the edge region no pass clips. The entire kernel
            // moves one pixel to the right for each subsequent output.
            taps.copyWithin(1, 0);
            taps[0] = 0;
        }
        resize(table, taps, y, 72, row);
        resize(table, taps, y, 96, row);
        // The 128-pixel source is already on the blur grid.
        pairTaps(table, y, BLUR_SIZE, taps);
    }
    return table;
}
