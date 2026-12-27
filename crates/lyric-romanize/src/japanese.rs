//! Japanese readings: IPADIC tokens (the dictionary kuromoji also uses),
//! split over the syllables they span, spelled in Hepburn.

use std::{borrow::Cow, cell::RefCell};

use lindera_segmenter::{mode::Mode, segmenter::Segmenter, worker::SegmentWorker};

pub use crate::hepburn::kana_to_romaji;
use crate::{Cell, is_space};

pub struct Token {
    pub surface: String,
    pub pos: String,
    pub pos_detail: String,
    pub reading: Option<String>,
    pub pronunciation: Option<String>,
}

// A worker owns the lattice and scratch space for one dictionary. Reuse
// them across lines. Lindera shrinks them after unusually large inputs.
thread_local! {
    static WORKER: RefCell<Option<SegmentWorker>> = RefCell::new(
        crate::ipadic::load()
            .ok()
            .map(|dict| Segmenter::new(Mode::Normal, dict, None).into_worker())
    );
}

pub fn tokenize(text: &str) -> Vec<Token> {
    WORKER.with_borrow_mut(|worker| {
        let Some(worker) = worker else {
            return Vec::new();
        };
        let Ok(mut tokens) = worker.segment(text) else {
            return Vec::new();
        };
        tokens
            .iter_mut()
            .map(|token| {
                let surface = token.surface.to_string();
                if token.word_id.is_system() {
                    return crate::ipadic::token(surface, token.word_id.id() as usize);
                }
                let details = token.details();
                let field = |index: usize| {
                    details
                        .get(index)
                        .filter(|value| **value != "*" && !value.is_empty())
                        .map(|value| value.to_string())
                };
                Token {
                    pos: field(0).unwrap_or_default(),
                    pos_detail: field(1).unwrap_or_default(),
                    reading: field(7),
                    pronunciation: field(8),
                    surface,
                }
            })
            .collect()
    })
}

pub fn is_kana(c: char) -> bool {
    matches!(c, '\u{3041}'..='\u{3096}' | '\u{30A1}'..='\u{30FA}' | 'ー')
}

pub fn is_japanese(c: char) -> bool {
    matches!(c, '\u{3040}'..='\u{30FF}' | '々' | '〆') || crate::is_han(c)
}

fn to_katakana(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            '\u{3041}'..='\u{3096}' => char::from_u32(c as u32 + 0x60).unwrap_or(c),
            _ => c,
        })
        .collect()
}

/// Splits a token's reading over its characters: kana read as themselves
/// and each kanji run takes what is left, all on the run's first character.
/// None when the reading does not fit the written kana.
pub fn align_reading(surface: &str, reading: &str) -> Option<Vec<String>> {
    struct Run {
        kana: bool,
        text: Vec<char>,
        from: usize,
    }
    let chars: Vec<char> = surface.chars().collect();
    let mut runs: Vec<Run> = Vec::new();
    for (index, &c) in chars.iter().enumerate() {
        let kana = is_kana(c);
        match runs.last_mut() {
            Some(last) if last.kana == kana => last.text.push(c),
            _ => runs.push(Run {
                kana,
                text: vec![c],
                from: index,
            }),
        }
    }
    let reading: Vec<char> = to_katakana(reading).chars().collect();
    let patterns: Vec<Option<Vec<char>>> = runs
        .iter()
        .map(|run| {
            run.kana.then(|| {
                to_katakana(&run.text.iter().collect::<String>())
                    .chars()
                    .collect()
            })
        })
        .collect();
    // Kanji runs take as little as they can, as a lazy pattern would.
    fn fit(patterns: &[Option<Vec<char>>], reading: &[char], taken: &mut Vec<String>) -> bool {
        let Some((first, rest)) = patterns.split_first() else {
            return reading.is_empty();
        };
        match first {
            Some(kana) => reading.starts_with(kana) && fit(rest, &reading[kana.len()..], taken),
            None => {
                for length in 1..=reading.len() {
                    taken.push(reading[..length].iter().collect());
                    if fit(rest, &reading[length..], taken) {
                        return true;
                    }
                    taken.pop();
                }
                false
            }
        }
    }
    let mut taken = Vec::new();
    if !fit(&patterns, &reading, &mut taken) {
        return None;
    }
    let mut out = vec![String::new(); chars.len()];
    let mut groups = taken.into_iter();
    for run in &runs {
        if run.kana {
            for (offset, c) in run.text.iter().enumerate() {
                out[run.from + offset] = to_katakana(&c.to_string());
            }
        } else {
            let reading = groups.next().unwrap_or_default();
            for (offset, piece) in split_over_kanji(&reading, run.text.len())
                .into_iter()
                .enumerate()
            {
                out[run.from + offset] = piece;
            }
        }
    }
    Some(out)
}

/// A kanji run's reading shared out over its kanji, syllable by syllable,
/// so a word sung over several syllables gets a reading on each.
fn split_over_kanji(reading: &str, kanji: usize) -> Vec<String> {
    if kanji == 1 {
        return vec![reading.to_owned()];
    }
    let mut starts = Vec::new();
    for (at, c) in reading.char_indices() {
        if let Some(&start) = starts.last() {
            let last = &reading[start..at];
            if "ャュョァィゥェォヮーンッ".contains(c)
                || (c == 'イ' && !last.ends_with(['ン', 'ッ']))
                || (c == 'ウ' && kana_to_romaji(last).ends_with(['o', 'u']))
            {
                continue;
            }
        }
        starts.push(at);
    }
    let count = starts.len();
    starts.push(reading.len());
    (0..kanji)
        .map(|i| reading[starts[i * count / kanji]..starts[(i + 1) * count / kanji]].to_owned())
        .collect()
}

/// Spellings the dictionary misreads, swapped for ones it knows before
/// tokenizing. Each keeps its length, so tokens still line up with the text.
const RESPELLINGS: [(&str, &str); 1] = [("失く", "無く")];

/// Tokens that romanized lyrics write as two words, and where the second
/// one starts.
fn second_word(surface: &str) -> Option<usize> {
    Some(match surface {
        "こんなに" | "そんなに" | "あんなに" | "どんなに" => 3,
        "という" | "といった" => 1,
        "二度と" => 2,
        _ => return None,
    })
}

const MACRONS: [(&str, &str); 10] = [
    ("ā", "aa"),
    ("ī", "ii"),
    ("ū", "uu"),
    ("ē", "ee"),
    ("ō", "oo"),
    ("Ā", "Aa"),
    ("Ī", "Ii"),
    ("Ū", "Uu"),
    ("Ē", "Ee"),
    ("Ō", "Oo"),
];

fn mark(c: char) -> Option<&'static str> {
    Some(match c {
        '、' => ",",
        '。' => ".",
        '「' | '」' | '『' | '』' => "\"",
        '！' => "!",
        '？' => "?",
        '～' | '〜' => "~",
        '・' | '　' => " ",
        '（' => "(",
        '）' => ")",
        _ => return None,
    })
}

/// Spoken contractions of a te-form helper stay on their verb: てる, てく.
fn contracted(token: &Token, previous: Option<&str>) -> bool {
    token.pos == "動詞"
        && token.pos_detail == "非自立"
        && (token.surface.starts_with(['て', 'で'])
            || (matches!(previous, Some("て" | "で"))
                && token.surface.starts_with(['く', 'き', 'け', 'こ'])))
}

/// Keep spaces at the edges and between scripts. A space run between
/// Japanese syllables is a timing gap within the same written phrase.
fn written_indices(cells: &mut [Cell]) -> Vec<usize> {
    let mut kept = Vec::with_capacity(cells.len());
    let mut next = 0;
    for i in 0..cells.len() {
        if is_space(cells[i].char) {
            continue;
        }
        if next > 0 && next < i && is_japanese(cells[next - 1].char) && is_japanese(cells[i].char) {
            for gap in &mut cells[next..i] {
                gap.out.clear();
            }
            kept.push(i);
        } else {
            kept.extend(next..=i);
        }
        next = i + 1;
    }
    kept.extend(next..cells.len());
    kept
}

pub(crate) fn read(cells: &mut [Cell], as_written: bool) {
    if !cells.iter().any(|cell| is_japanese(cell.char)) {
        return;
    }
    let kept = written_indices(cells);
    let mut text: String = kept.iter().map(|&i| cells[i].char).collect();
    let mut respelled = false;
    for (from, to) in RESPELLINGS {
        if text.contains(from) {
            text = text.replace(from, to);
            respelled = true;
        }
    }
    let tokens = tokenize(&text);
    let mut remaining = text.as_str();
    let mut at = 0;
    let mut previous_pos = None;
    let mut previous_surface = None;
    // A small tsu that ends one token doubles the sound starting the next.
    let mut carried = String::new();
    for token in &tokens {
        // The segmenter skips whitespace. Count only the skipped characters
        // and the current token, then borrow that part of the cell map.
        let Some((skipped, rest)) = remaining.split_once(token.surface.as_str()) else {
            break;
        };
        remaining = rest;
        at += skipped.chars().count();
        let end = at + token.surface.chars().count();
        let indices = &kept[at..end];
        at = end;
        let before = previous_pos.replace(token.pos.as_str());
        let surface = if respelled {
            Cow::Owned(indices.iter().map(|&i| cells[i].char).collect::<String>())
        } else {
            Cow::Borrowed(token.surface.as_str())
        };
        if !surface.chars().any(is_japanese) {
            carried.clear();
            continue;
        }
        let particle = token.pos == "助詞";
        // Endings stay on their word: a verb's te-form or past tense.
        let attaches = ((token.pos == "助動詞" || token.pos_detail == "接続助詞")
            && before.is_some_and(|pos| ["動詞", "形容詞", "助動詞"].contains(&pos)))
            || token.pos_detail == "接尾"
            || contracted(token, previous_surface);
        previous_surface = Some(token.surface.as_str());
        let kana = if as_written {
            token.reading.as_deref()
        } else {
            token.pronunciation.as_deref().or(token.reading.as_deref())
        };
        let kana = match kana {
            Some(kana) => kana,
            None if surface.chars().all(is_kana) => token.surface.as_str(),
            None => {
                carried.clear();
                continue;
            }
        };
        let kana = match (particle, surface.as_ref()) {
            (true, "は") => "ワ",
            (true, "へ") => "エ",
            _ => kana,
        };
        let aligned = align_reading(&surface, kana).unwrap_or_else(|| {
            let mut pieces = vec![String::new(); indices.len()];
            pieces[0] = to_katakana(kana);
            pieces
        });
        // One piece of reading per syllable the token spans.
        let mut groups: Vec<(usize, String)> = Vec::new();
        for (offset, &index) in indices.iter().enumerate() {
            let piece = &aligned[offset];
            match groups.last_mut() {
                Some((first, text)) if cells[*first].owner == cells[index].owner => {
                    text.push_str(piece)
                }
                _ => groups.push((index, piece.clone())),
            }
        }
        // Small kana and long marks belong to the sound before them; a small
        // tsu doubles the sound after it.
        for index in 1..groups.len() {
            let (head, tail) = groups.split_at_mut(index);
            let before = &mut head[index - 1].1;
            let group = &mut tail[0].1;
            while let Some(first) = group.chars().next() {
                if !"ャュョァィゥェォヮー".contains(first) {
                    break;
                }
                before.push(first);
                group.remove(0);
            }
            if before.ends_with('ッ') && !group.is_empty() {
                before.pop();
                group.insert(0, 'ッ');
            }
        }
        if let Some(first) = groups.first_mut() {
            first.1.insert_str(0, &carried);
        }
        carried.clear();
        if let Some(last) = groups.last_mut()
            && last.1.ends_with('ッ')
        {
            last.1.pop();
            carried.push('ッ');
        }
        for &index in indices {
            cells[index].out.clear();
        }
        let spell = |kana: &str| {
            let mut romaji = if particle && surface == "を" && as_written {
                "wo".to_owned()
            } else {
                kana_to_romaji(kana)
            };
            if as_written {
                for (from, to) in MACRONS {
                    if romaji.contains(from) {
                        romaji = romaji.replace(from, to);
                    }
                }
            }
            romaji
        };
        let split = second_word(&surface).filter(|&offset| offset < aligned.len());
        for (number, (first, kana)) in groups.iter().enumerate() {
            cells[*first].out = spell(kana);
            if number == 0 && !attaches {
                cells[*first].start = true;
            }
        }
        if let Some(offset) = split
            && let Some(&index) = indices.get(offset)
        {
            if groups.iter().any(|(first, _)| *first == index) {
                cells[index].start = true;
            } else if groups.len() == 1 {
                let head: String = aligned[..offset].concat();
                let tail: String = aligned[offset..].concat();
                cells[groups[0].0].out = format!("{} {}", spell(&head), spell(&tail));
            }
        }
    }
    for cell in cells.iter_mut() {
        if let Some(latin) = mark(cell.char)
            && cell.out == cell.char.to_string()
        {
            cell.out = latin.to_owned();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn readings_split_over_the_kana_around_a_kanji() {
        let split = |surface, reading| align_reading(surface, reading);
        assert_eq!(split("抱い", "ダイ"), Some(vec!["ダ".into(), "イ".into()]));
        assert_eq!(
            split("一緒", "イッショ"),
            Some(vec!["イッ".into(), "ショ".into()])
        );
        assert_eq!(
            split("金輪際", "コンリンザイ"),
            Some(vec!["コン".into(), "リン".into(), "ザイ".into()])
        );
        assert_eq!(
            split("呼吸", "コキュウ"),
            Some(vec!["コ".into(), "キュウ".into()])
        );
        assert_eq!(
            split("悠久", "ユウキュウ"),
            Some(vec!["ユウ".into(), "キュウ".into()])
        );
        assert_eq!(split("行く", "ユク"), Some(vec!["ユ".into(), "ク".into()]));
        assert_eq!(split("言う", "ユー"), None);
    }

    #[test]
    fn hepburn_matches_kuroshiro() {
        assert_eq!(kana_to_romaji("トウキョウ"), "toukyou");
        assert_eq!(kana_to_romaji("コーヒー"), "kōhī");
        assert_eq!(kana_to_romaji("チョット"), "chotto");
        assert_eq!(kana_to_romaji("キンエン"), "kin'en");
        assert_eq!(kana_to_romaji("シンブン"), "shimbun");
    }
}
