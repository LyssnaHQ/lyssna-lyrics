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
    // Each pair sends the same quarter-sum left and right. Include
    // a zero beyond the last tap to finish the last pair.
    for (let i = BLUR_PASSES - 1; i >= 0; i--) {
        next.fill(0);
        let previousTap = 0;
        for (let x = row > radius ? row - radius : 0; x <= row + radius + 1; x++) {
            const tap = current[x];
            const sum = (tap + previousTap) * 0.25;
            previousTap = tap;
            next[x + i] += sum;
            next[x > i ? x - i - 1 : 0] += sum;
        }
        radius += i + 1;
        const previous = current;
        current = next;
        next = previous;
    }
}

// Pair adjacent samples starting at the first input touched by the
// blur. One bilinear read at b / (a + b) restores both contributions.
function pairTaps(table, y, size, row, x) {
    let slot = 4 * (FILTER_ROWS[size] * HALF + y);
    for (; x < size; x += 2) {
        const sum = row[x] + row[x + 1];
        if (!sum) break;
        table[slot] = (x + 0.5 + row[x + 1] / sum) / size;
        table[slot + 1] = sum;
        // Fill RG, then BA, then jump to the same column one row down.
        slot += (slot & 2) ? HALF * 4 - 2 : 2;
    }
}

function resize(table, taps, y, size, row, i) {
    row.fill(0);
    const step = size / BLUR_SIZE;
    // Shift by one so the right index is nonnegative. Truncation
    // clamps the first left index, which can fall between -1 and 0.
    let u = (i + 0.5) * step + 0.5;
    const first = (u - 1) | 0;
    for (; i <= y + RADIUS; i++, u += step) {
        const right = u | 0;
        const tap = taps[i];
        const high = (u - right) * tap;
        row[right ? right - 1 : 0] += tap - high;
        row[right] += high;
    }
    pairTaps(table, y, size, row, first);
}

export function videoFilter() {
    const table = new Float32Array(FILTER_HEIGHT * HALF * 4);
    // Eight passes swap buffers an even number of times. The weights
    // end up in taps, so resizing can reuse the other buffer.
    const taps = new Float32Array(BLUR_SIZE);
    const row = new Float32Array(BLUR_SIZE);
    for (let y = 0; y < HALF; y++) {
        if (y <= RADIUS) weights(y, taps, row);
        else {
            // Beyond the edge region no pass clips. The entire kernel
            // moves one pixel to the right for each subsequent output.
            taps.copyWithin(1, 0);
            taps[0] = 0;
        }
        const start = Math.max(0, y - RADIUS);
        resize(table, taps, y, 72, row, start);
        resize(table, taps, y, 96, row, start);
        // The 128-pixel source is already on the blur grid.
        pairTaps(table, y, BLUR_SIZE, taps, start);
    }
    return table;
}
