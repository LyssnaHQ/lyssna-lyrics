// Reader for scripts/pack-script.mjs. Each module import resumes the
// same two bit streams. No allocation or imports are needed in Wasm.
use super::{byte, expand_words, unreachable};
use core::slice;

const BITS: usize = 10;
const DISTANCE_BITS: usize = 7;
const DISTANCE_SLOTS: usize = 1 << DISTANCE_BITS;
const SLOTS: usize = 1 << BITS;
const CONTEXTS: usize = 16;
const DISTANCES: usize = 24;

struct State {
    tables: [[u16; SLOTS]; CONTEXTS],
    distances: [[u16; DISTANCE_SLOTS]; DISTANCES],
    bits: usize,
    offset: usize,
    written: usize,
    distance: usize,
}

// Decode a canonical tree once. Each slot packs the symbol and the
// number of bits consumed. The input stores the first bit at the low end.
fn table(entries: &mut [u16], widths: &[u8]) {
    let mut lengths = [0; 288];
    let mut next = [0usize; BITS + 1];
    for (i, len) in lengths.iter_mut().take(widths.len() * 2).enumerate() {
        *len = (byte(widths, i >> 1) >> ((i & 1) * 4)) & 15;
        let Some(count) = next.get_mut(*len) else { unreachable() };
        *count += 1;
    }
    let mut start = 0;
    for entry in next.iter_mut().skip(1) {
        let uses = *entry;
        *entry = start;
        start = (start + uses) << 1;
    }
    for (symbol, &width) in lengths.iter().enumerate().take(widths.len() * 2) {
        if width == 0 {
            continue;
        }
        let Some(code) = next.get_mut(width) else { unreachable() };
        let mut index = code.reverse_bits() >> (32 - width);
        *code += 1;
        while index < entries.len() {
            entries[index] = ((symbol << 4) | width) as u16;
            index += 1 << width;
        }
    }
}

fn look(input: &[u8], pos: usize) -> usize {
    let Some(word) = input.get(pos >> 3..).and_then(|s| s.first_chunk::<4>()) else { unreachable() };
    (u32::from_le_bytes(*word) >> (pos & 7)) as usize
}

// Match bytes do not overlap, but the padding can. Read the entire block
// before writing it, even when the distance is shorter than N.
fn transfer<const N: usize>(words: &mut [u8], from: usize, to: usize) {
    let Some(block) = words.get(from..).and_then(|s| s.first_chunk::<N>()).copied() else { unreachable() };
    let Some(dest) = words.get_mut(to..).and_then(|s| s.first_chunk_mut::<N>()) else { unreachable() };
    *dest = block;
}

impl State {
    fn initialize(&mut self, input: &[u8]) {
        let groups = byte(input, 264);
        let count = byte(input, 265);
        let mut pos = 266;
        for i in 0..groups + count {
            let entries: &mut [u16] = if i < groups {
                self.distances.get_mut(i).unwrap_or_else(|| unreachable())
            } else {
                self.tables.get_mut(i - groups).unwrap_or_else(|| unreachable())
            };
            let stop = pos + if i < groups { 16 } else { 144 };
            let Some(widths) = input.get(pos..stop) else { unreachable() };
            table(entries, widths);
            pos = stop;
        }
        self.bits = pos * 8;
        self.offset = look(input, 32) * 8;
    }

    fn inflate(&mut self, input: &[u8], words: &mut [u8], end: usize) {
        if self.bits == 0 {
            self.initialize(input);
        }
        let Some(context) = input.get(8..264) else { unreachable() };
        let mut written = self.written;
        let mut last = if written == 0 { 0 } else { byte(words, written - 1) };
        let mut bits = self.bits;
        let mut offset = self.offset;
        let mut distance = self.distance;
        while written < end {
            // Look up the distance in parallel with the literal or length.
            // Only a match advances this stream. Both streams have padding.
            let Some(entries) = self.tables.get(byte(context, last)) else { unreachable() };
            let entry = entries[look(input, bits) & (SLOTS - 1)] as usize;
            bits += entry & 15;
            let symbol = entry >> 4;
            let prefix = look(input, offset);
            let group = (written >> 15).min(DISTANCES - 1);
            let code = self.distances[group][prefix & (DISTANCE_SLOTS - 1)] as usize;
            let width = code & 15;
            let extra = code >> 4;
            // An unaligned 32-bit read gives at least 25 bits. After the
            // distance code, only very long distances need another read.
            let rest = if extra > 32 - 7 - DISTANCE_BITS {
                look(input, offset + width)
            } else {
                prefix >> width
            };
            let delta = (1 << extra) | (rest & ((1 << extra) - 1));
            let taken = width + extra;
            if symbol < 256 {
                let Some(out) = words.get_mut(written) else { unreachable() };
                *out = symbol as u8;
                last = symbol;
                written += 1;
            } else {
                offset += taken;
                // Width zero repeats the last match distance.
                if extra != 0 {
                    distance = delta;
                }
                let len = symbol - 254;
                // A match is 2..33 bytes. The second block only runs for
                // 17..33, so it uses at most the 16 bytes of padding.
                let start = written - distance;
                transfer::<16>(words, start, written);
                if len > 16 {
                    transfer::<17>(words, start + 16, written + 16);
                }
                written += len;
                last = byte(words, start + len - 1);
            }
        }
        self.written = written;
        self.bits = bits;
        self.offset = offset;
        self.distance = distance;
    }
}

// Each non-shared Wasm instance has a fresh zeroed state. Keep it beside
// the stack so it fits in the module's first page without a host allocation.
static mut STATE: State = State {
    tables: [[0; SLOTS]; CONTEXTS],
    distances: [[0; DISTANCE_SLOTS]; DISTANCES],
    bits: 0,
    offset: 0,
    written: 0,
    distance: 0,
};

/// # Safety
/// Use one instance per stream. Calls must be sequential and keep the same
/// start, input length and word stream size. The host provides exclusive
/// storage after the module's initial memory for length + size + output + 48
/// bytes. Each region has vector padding. The word stream starts with
/// initial bytes of shared history, if any.
#[no_mangle]
pub unsafe extern "C" fn read(
    start: *mut u8,
    length: usize,
    size: usize,
    from: usize,
    end: usize,
    output: usize,
    initial: usize,
) {
    // No imports or shared memory, so the host cannot re-enter this call.
    let state = unsafe { &mut *core::ptr::addr_of_mut!(STATE) };
    let data = unsafe { slice::from_raw_parts_mut(start, length + size + output + 48) };
    let Some((input, rest)) = data.split_at_mut_checked(length + 16) else { unreachable() };
    let Some((words, out)) = rest.split_at_mut_checked(size + 16) else { unreachable() };
    if end > size || from > end || initial > end {
        unreachable()
    }
    if state.bits == 0 {
        state.written = initial;
    }
    // A downloaded panel supplies the whole word stream as history.
    if state.written < end {
        state.inflate(input, words, end);
    }
    if state.written > size || expand_words(words, out, from, end) != output {
        unreachable()
    }
}
