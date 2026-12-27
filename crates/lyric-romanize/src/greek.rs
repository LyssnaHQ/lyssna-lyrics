//! Greek letters and two-letter sounds following ELOT 743.

use std::borrow::Cow;

use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

use crate::{Cell, capitalised, is_greek, lower};

fn greek_letter(c: char) -> Option<&'static str> {
    Some(match c {
        'α' => "a",
        'β' => "v",
        'γ' => "g",
        'δ' => "d",
        'ε' => "e",
        'ζ' => "z",
        'η' => "i",
        'θ' => "th",
        'ι' => "i",
        'κ' => "k",
        'λ' => "l",
        'μ' => "m",
        'ν' => "n",
        'ξ' => "x",
        'ο' => "o",
        'π' => "p",
        'ρ' => "r",
        'σ' | 'ς' => "s",
        'τ' => "t",
        'υ' => "y",
        'φ' => "f",
        'χ' => "ch",
        'ψ' => "ps",
        'ω' => "o",
        _ => return None,
    })
}

fn romanize_greek_run(run: &str) -> String {
    let capital = run.chars().next().is_some_and(|c| lower(c) != c);
    // The two lowercase forms of sigma have the same sound and both
    // count as voiceless. Case folding can stream along with accent removal.
    let mut letters = run
        .nfd()
        .filter(|&c| !is_combining_mark(c))
        .flat_map(char::to_lowercase)
        .peekable();
    let mut out = String::with_capacity(run.len());
    while let Some(c) = letters.next() {
        let pair = match (c, letters.peek().copied()) {
            ('α' | 'ε', Some('υ')) => {
                letters.next();
                out.push(if c == 'α' { 'a' } else { 'e' });
                let voiceless = letters.peek().is_none_or(|&next| "θκξπσςτφχψ".contains(next));
                out.push(if voiceless { 'f' } else { 'v' });
                continue;
            }
            ('ο', Some('υ')) => "ou",
            ('μ', Some('π')) => "b",
            ('ν', Some('τ')) => "nt",
            ('γ', Some('γ')) => "ng",
            ('γ', Some('κ')) => "gk",
            _ => {
                if let Some(latin) = greek_letter(c) {
                    out.push_str(latin);
                } else {
                    out.push(c);
                }
                continue;
            }
        };
        letters.next();
        out.push_str(pair);
    }
    if capital { capitalised(&out) } else { out }
}

pub fn romanize_greek(text: &str) -> String {
    let mut out = String::new();
    let mut run = String::new();
    for c in text.chars().chain(['\0']) {
        if is_greek(c) {
            run.push(c);
            continue;
        }
        if !run.is_empty() {
            out.push_str(&romanize_greek_run(&run));
            run.clear();
        }
        if c != '\0' {
            out.push(c);
        }
    }
    out
}

/// Greek letters, read a syllable's share at a time.
pub(crate) fn read(cells: &mut [Cell]) {
    let mut index = 0;
    while index < cells.len() {
        if !is_greek(cells[index].char) {
            index += 1;
            continue;
        }
        let mut end = index;
        while end < cells.len()
            && is_greek(cells[end].char)
            && cells[end].owner == cells[index].owner
        {
            end += 1;
        }
        let run: String = cells[index..end].iter().map(|cell| cell.char).collect();
        cells[index].out = romanize_greek_run(&run).into();
        for cell in &mut cells[index + 1..end] {
            cell.out = Cow::Borrowed("");
        }
        index = end;
    }
}
