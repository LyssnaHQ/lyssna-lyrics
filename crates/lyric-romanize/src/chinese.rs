//! Longest-match sentence readings from the shared pinyin-converter data.
//! scripts/build-pinyin.mjs compiles the immutable table. Looking up a
//! phrase does not copy the dictionary or build a hash map at startup.

use std::borrow::Cow;

use crate::{Cell, is_han};

static TABLE: &[u8] = include_bytes!("../pinyin.bin");

fn short(at: usize) -> usize {
    u16::from_le_bytes(TABLE[at..at + 2].try_into().unwrap()) as usize
}

fn offset(at: usize) -> usize {
    u32::from_le_bytes(TABLE[at..at + 4].try_into().unwrap()) as usize
}

// Each populated page contains 512 pairs of (default syllable, suffix list).
fn entry(c: char) -> (usize, usize) {
    let code = c as usize;
    let page = offset(code / 512 * 4);
    if page == 0 {
        return (0, 0);
    }
    let at = page + code % 512 * 6;
    (short(at), offset(at + 2))
}

fn syllable(at: usize) -> &'static str {
    let bytes = &TABLE[at..];
    let end = bytes.iter().position(|&b| b == 0).unwrap();
    std::str::from_utf8(&bytes[..end]).unwrap()
}

struct Word {
    bytes: usize,
    changes: Option<usize>,
}

// Every longer prefix also has more UTF-8 bytes. The first matching
// block wins. Compare slices in place, without allocating a suffix.
fn longest(head: char, suffix: &str) -> Option<Word> {
    let (default, mut block) = entry(head);
    while block != 0 && TABLE[block] != 0 {
        let size = TABLE[block] as usize;
        let stride = TABLE[block + 1] as usize * 2;
        let count = short(block + 2);
        let keys = block + 4;
        let changes = keys + size * count;
        if let Some(prefix) = suffix.as_bytes().get(..size) {
            let mut lo = 0;
            let mut hi = count;
            while lo < hi {
                let mid = (lo + hi) / 2;
                let start = keys + mid * size;
                match TABLE[start..start + size].cmp(prefix) {
                    std::cmp::Ordering::Less => lo = mid + 1,
                    std::cmp::Ordering::Greater => hi = mid,
                    std::cmp::Ordering::Equal => {
                        return Some(Word {
                            bytes: head.len_utf8() + size,
                            changes: (stride != 0).then_some(changes + mid * stride),
                        });
                    }
                }
            }
        }
        block = changes + count * stride;
    }
    (default != 0).then_some(Word {
        bytes: head.len_utf8(),
        changes: None,
    })
}

fn assign(cells: &mut [Cell], cursor: &mut usize, c: char, reading: Cow<'static, str>) {
    if let Some(found) = cells[*cursor..].iter().position(|cell| cell.char == c) {
        let cell = &mut cells[*cursor + found];
        cell.out = reading;
        cell.start = true;
        *cursor += found + 1;
    }
}

// Sentence mode groups adjacent unknown characters. Such a run supplies
// one syllable, so it only aligns when it contains exactly one Han letter.
fn unmatched(cells: &mut [Cell], cursor: &mut usize, text: &str) {
    let mut han = text.chars().filter(|&c| is_han(c));
    if let (Some(c), None) = (han.next(), han.next()) {
        assign(cells, cursor, c, Cow::Owned(text.to_owned()));
    }
}

pub(crate) fn read(cells: &mut [Cell]) {
    if !cells.iter().any(|cell| is_han(cell.char)) {
        return;
    }
    let text: String = cells.iter().map(|cell| cell.char).collect();
    let mut cursor = 0;
    let mut at = 0;
    let mut start = 0;
    while let Some(c) = text[at..].chars().next() {
        let next = at + c.len_utf8();
        if let Some(word) = longest(c, &text[next..]) {
            unmatched(cells, &mut cursor, &text[start..at]);
            for (i, letter) in text[at..at + word.bytes].chars().enumerate() {
                if is_han(letter) {
                    let change = word.changes.map_or(0, |p| short(p + 2 * i));
                    let reading = if change == 0 { entry(letter).0 } else { change };
                    assign(cells, &mut cursor, letter, Cow::Borrowed(syllable(reading)));
                }
            }
            at += word.bytes;
            start = at;
        } else {
            if c.is_whitespace() || "。，、；：？！（）《》「」『』【】".contains(c) {
                unmatched(cells, &mut cursor, &text[start..at]);
                start = next;
            }
            at = next;
        }
    }
    unmatched(cells, &mut cursor, &text[start..]);
}
