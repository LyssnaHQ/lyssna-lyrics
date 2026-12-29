// Rebuild with npm run build:expand-words.
#![no_std]

use core::arch::wasm32::{i8x16_bitmask, i8x16_lt, i8x16_splat, unreachable, v128_load};
use core::panic::PanicInfo;
use core::slice;

#[panic_handler]
fn panic(_: &PanicInfo) -> ! {
    unreachable()
}

// Trap on malformed ranges without linking formatting routines into the decoder.
fn byte(data: &[u8], index: usize) -> usize {
    *data.get(index).unwrap_or_else(|| unreachable()) as usize
}

fn copy(dst: &mut [u8], pos: usize, src: &[u8], start: usize, len: usize) {
    let Some(source) = src.get(start..start + len) else { unreachable() };
    let Some(target) = dst.get_mut(pos..pos + len) else { unreachable() };
    target.copy_from_slice(source);
}

// Signed bytes below 32 include both token ranges, 0..31 and 128..255.
// A zero mask gives 16 literal bytes. Otherwise stop at the first token.
fn literals(input: &[u8], pos: usize) -> usize {
    let Some(block) = input.get(pos..pos + 16) else { unreachable() };
    // SAFETY: The checked block contains a full vector. Alignment is not required.
    let chunk = unsafe { v128_load(block.as_ptr().cast()) };
    i8x16_bitmask(i8x16_lt(chunk, i8x16_splat(32))).trailing_zeros() as usize
}

/// Expand one stream produced by scripts/pack-words.mjs.
///
/// # Safety
/// The host must reserve length + size + 32 bytes starting at start.
/// Each region has a final 16 bytes for a full vector read or write.
#[no_mangle]
pub unsafe extern "C" fn expand(start: *mut u8, length: usize, size: usize) {
    let buffer = unsafe { slice::from_raw_parts_mut(start, length + size + 32) };
    let Some((input, output)) = buffer.split_at_mut_checked(length + 16) else { unreachable() };
    let Some(header) = input.first_chunk::<10>() else { unreachable() };
    let end = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    let count = u16::from_le_bytes([header[8], header[9]]) as usize;
    if count > 669 || end > length || length < 10 {
        unreachable()
    }

    // Skip the literal range. Even 669 entries of 256 bytes leave room
    // for the offset above the low eight bits holding the word length.
    let mut words = [0; 768];
    let mut pos = 10;
    for i in 0..count {
        let len = byte(input, pos);
        let code = if i < 29 { i + 3 } else { i + 99 };
        words[code] = ((pos + 1) << 8) | len;
        pos += 1 + len;
    }

    let mut written = 0;
    while pos < end {
        let run = literals(input, pos).min(end - pos);
        copy(output, written, input, pos, 16);
        written += run;
        pos += run;
        if run == 16 || pos == end {
            continue;
        }

        let code = byte(input, pos);
        pos += 1;
        if code == 0 {
            copy(output, written, input, pos, 1);
            written += 1;
            pos += 1;
            continue;
        }
        let index = if code <= 2 {
            pos += 1;
            code * 256 + byte(input, pos - 1)
        } else {
            code
        };

        let entry = words[index];
        let offset = entry >> 8;
        let len = entry & 255;
        // The next token or the raw tail overwrites any extra bytes.
        let mut i = 0;
        while i < len {
            copy(output, written + i, input, offset + i, 16);
            i += 16;
        }
        written += len;
    }

    if written + length - end != size {
        unreachable()
    }
    copy(output, written, input, end, length - end);
}
