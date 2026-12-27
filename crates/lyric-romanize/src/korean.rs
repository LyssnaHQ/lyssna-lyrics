//! Revised Romanization of Hangul. Pronunciation changes at the boundary
//! between the final consonant and the next syllable's initial.

use crate::{Cell, is_hangul};

const INITIALS: [&str; 19] = [
    "g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p",
    "h",
];
const VOWELS: [&str; 21] = [
    "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we",
    "wi", "yu", "eu", "ui", "i",
];
const FINALS: [&str; 28] = [
    "", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p",
    "t", "t", "ng", "t", "t", "k", "t", "p", "t",
];
// Final consonant index to (final left behind, initial carried over).
fn carry(final_: usize) -> (usize, usize) {
    match final_ {
        1 => (0, 0),
        2 => (0, 1),
        3 => (1, 10),
        4 => (0, 2),
        5 => (4, 12),
        6 => (4, 11),
        7 => (0, 3),
        8 => (0, 5),
        9 => (8, 0),
        10 => (8, 6),
        11 => (8, 7),
        12 => (8, 10),
        13 => (8, 16),
        14 => (8, 17),
        15 => (0, 5),
        16 => (0, 6),
        17 => (0, 7),
        18 => (17, 10),
        19 => (0, 9),
        20 => (0, 10),
        22 => (0, 12),
        23 => (0, 14),
        24 => (0, 15),
        25 => (0, 16),
        26 => (0, 17),
        27 => (0, 11),
        _ => (final_, 11),
    }
}
const K_CLASS: [usize; 5] = [1, 2, 3, 9, 24];
const T_CLASS: [usize; 7] = [7, 19, 20, 22, 23, 25, 27];
const P_CLASS: [usize; 5] = [17, 18, 26, 11, 14];

fn aspirate(initial: usize) -> Option<usize> {
    match initial {
        0 => Some(15),
        3 => Some(16),
        12 => Some(14),
        _ => None,
    }
}

fn stop_aspirate(final_: usize) -> Option<usize> {
    match final_ {
        1 => Some(15),
        7 => Some(16),
        17 => Some(17),
        22 => Some(14),
        _ => None,
    }
}

struct Syllable {
    initial: usize,
    vowel: usize,
    final_: usize,
    lateral: bool,
}

impl Syllable {
    fn new(c: char) -> Self {
        let code = (c as usize).saturating_sub(0xAC00);
        Self {
            initial: code / 588,
            vowel: (code % 588) / 28,
            final_: code % 28,
            lateral: false,
        }
    }

    fn link(&mut self, next: &mut Self) {
        let final_ = self.final_;
        if final_ == 0 {
            return;
        }
        if next.initial == 11 && final_ != 21 {
            (self.final_, next.initial) = carry(final_);
            if next.vowel == 20 && next.initial == 3 {
                next.initial = 12;
            }
            if next.vowel == 20 && next.initial == 16 {
                next.initial = 14;
            }
        } else if let (true, Some(initial)) =
            ([27, 6, 15].contains(&final_), aspirate(next.initial))
        {
            self.final_ = match final_ {
                27 => 0,
                6 => 4,
                _ => 8,
            };
            next.initial = initial;
        } else if let (18, Some(initial)) = (next.initial, stop_aspirate(final_)) {
            self.final_ = 0;
            next.initial = initial;
        } else if next.initial == 2 || next.initial == 6 {
            if K_CLASS.contains(&final_) {
                self.final_ = 21;
            } else if T_CLASS.contains(&final_) {
                self.final_ = 4;
            } else if P_CLASS.contains(&final_) {
                self.final_ = 16;
            } else if final_ == 8 && next.initial == 2 {
                next.initial = 5;
                next.lateral = true;
            }
        } else if next.initial == 5 {
            if final_ == 4 || final_ == 8 {
                self.final_ = 8;
                next.lateral = true;
            } else if final_ == 16 || final_ == 21 {
                next.initial = 2;
            } else if K_CLASS.contains(&final_) {
                self.final_ = 21;
                next.initial = 2;
            } else if P_CLASS.contains(&final_) {
                self.final_ = 16;
                next.initial = 2;
            }
        }
    }

    fn append(&self, out: &mut String) {
        out.push_str(if self.lateral {
            "l"
        } else {
            INITIALS[self.initial]
        });
        out.push_str(VOWELS[self.vowel]);
        out.push_str(FINALS[self.final_]);
    }
}

/// Each syllable of a Hangul run as it sounds next to its neighbours.
pub fn korean_syllables(run: &str) -> Vec<String> {
    let mut remaining = run.chars().map(Syllable::new).peekable();
    let mut sounds = Vec::with_capacity(run.len() / 3);
    while let Some(mut current) = remaining.next() {
        if let Some(next) = remaining.peek_mut() {
            current.link(next);
        }
        let mut sound = String::new();
        current.append(&mut sound);
        sounds.push(sound);
    }
    sounds
}

pub fn romanize_korean(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut pending: Option<Syllable> = None;
    for c in text.chars().chain(['\0']) {
        let mut next = is_hangul(c).then(|| Syllable::new(c));
        if let Some(mut current) = pending {
            if let Some(next) = &mut next {
                current.link(next);
            }
            current.append(&mut out);
        }
        if next.is_none() && c != '\0' {
            out.push(c);
        }
        pending = next;
    }
    out
}

pub(crate) fn read(cells: &mut [Cell]) {
    for run in cells.split_mut(|cell| !is_hangul(cell.char)) {
        if run.is_empty() {
            continue;
        }
        // Carry pronunciation across timing boundaries, but build just one
        // string per timed piece. Only the next syllable can affect this one.
        let mut current = Syllable::new(run[0].char);
        let mut start = 0;
        let mut sound = String::new();
        for index in 1..run.len() {
            let mut next = Syllable::new(run[index].char);
            current.link(&mut next);
            current.append(&mut sound);
            if run[index].owner == run[start].owner {
                run[index].out = "".into();
            } else {
                run[start].out = std::mem::take(&mut sound).into();
                start = index;
            }
            current = next;
        }
        current.append(&mut sound);
        run[start].out = sound.into();
    }
}
