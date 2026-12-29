// Rebuild with npm run build:expand-words.
#![no_std]

#[cfg(script)]
mod entry;

use core::arch::wasm32::{i8x16_bitmask, i8x16_lt, i8x16_splat, unreachable, v128_load, v128_store};
use core::panic::PanicInfo;
#[cfg(not(script))]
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
fn copy_literals(input: &[u8], pos: usize, output: &mut [u8], written: usize) -> usize {
    let Some(block) = input.get(pos..pos + 16) else { unreachable() };
    let Some(target) = output.get_mut(written..written + 16) else { unreachable() };
    // SAFETY: Both nonoverlapping slices hold a full vector. Alignment is not required.
    let chunk = unsafe { v128_load(block.as_ptr().cast()) };
    unsafe { v128_store(target.as_mut_ptr().cast(), chunk) };
    i8x16_bitmask(i8x16_lt(chunk, i8x16_splat(32))).trailing_zeros() as usize
}

/// Expand one stream produced by scripts/pack-words.mjs.
///
/// # Safety
/// The host must reserve length + size + 32 bytes starting at start.
/// Each region has a final 16 bytes for a full vector read or write.
#[cfg(not(script))]
#[no_mangle]
pub unsafe extern "C" fn expand(start: *mut u8, length: usize, size: usize) {
    let buffer = unsafe { slice::from_raw_parts_mut(start, length + size + 32) };
    let Some((input, output)) = buffer.split_at_mut_checked(length + 16) else { unreachable() };
    let Some(header) = input.first_chunk::<10>() else { unreachable() };
    let end = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if end > length || length < 10 {
        unreachable()
    }
    let written = expand_words(input, output, 0, end);
    if written + length - end != size {
        unreachable()
    }
    copy(output, written, input, end, length - end);
}

// A segmented script starts each part at a token boundary. The first
// part and standalone word streams start immediately after the dictionary.
fn expand_words(input: &[u8], output: &mut [u8], from: usize, end: usize) -> usize {
    let count = byte(input, 8) | byte(input, 9) << 8;
    if count > 1689 {
        unreachable()
    }

    // Skip the literal range. Even 1689 entries of 256 bytes leave room
    // for the offset above the low eight bits holding the word length.
    let prefixes = if count > 669 { 6 } else { 2 };
    let mut words = [0; 7 * 256];
    let mut pos = 10;
    for i in 0..count {
        let len = byte(input, pos);
        let slot = i + 1 + prefixes;
        let code = if slot < 32 { slot } else { slot + 96 };
        let Some(entry) = words.get_mut(code) else { unreachable() };
        *entry = ((pos + 1) << 8) | len;
        pos += 1 + len;
    }

    pos = pos.max(from);
    let mut written = 0;
    while pos < end {
        let run = copy_literals(input, pos, output, written);
        written += run;
        pos += run;
        if pos >= end {
            // Clip only the last vector. The raw tail replaces any overrun.
            written -= pos - end;
            break;
        }
        if run == 16 {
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
        // Input padding lets us read ahead even for a final single-byte code.
        let pair = code * 256 + byte(input, pos);
        let index = if code <= prefixes { pair } else { code };
        pos += (code <= prefixes) as usize;

        let Some(&entry) = words.get(index) else { unreachable() };
        let offset = entry >> 8;
        let len = entry & 255;
        // Most words fit in one vector. The next token or raw tail overwrites any extra bytes.
        copy(output, written, input, offset, 16);
        if len > 16 {
            copy(output, written + 16, input, offset + 16, len - 16);
        }
        written += len;
    }

    written
}
