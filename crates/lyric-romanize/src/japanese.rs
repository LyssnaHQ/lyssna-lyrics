//! Japanese readings: IPADIC tokens (the dictionary kuromoji also uses),
//! split over the syllables they span, spelled in Hepburn.

use std::borrow::Cow;

use lindera_segmenter::token::Token as Segment;

pub use crate::hepburn::kana_to_romaji;
use crate::{Cell, ipadic, is_space};

pub struct Token {
    pub surface: String,
    pub pos: String,
    pub pos_detail: String,
    pub reading: Option<String>,
    pub pronunciation: Option<String>,
}

/// Owned tokens for callers that need both spellings beyond segmentation.
pub fn tokenize(text: &str) -> Vec<Token> {
    ipadic::with_tokens(text, |tokens| {
        tokens
            .iter()
            .map(ipadic::entry)
            .map(|entry| Token {
                surface: entry.surface.to_owned(),
                pos: entry.pos.to_owned(),
                pos_detail: entry.pos_detail.to_owned(),
                reading: entry.reading.decode().map(Cow::into_owned),
                pronunciation: entry.pronunciation.decode().map(Cow::into_owned),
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

fn to_katakana(text: &str) -> Cow<'_, str> {
    let hiragana = |c: char| matches!(c, '\u{3041}'..='\u{3096}');
    if !text.contains(hiragana) {
        return Cow::Borrowed(text);
    }
    let mut result = String::with_capacity(text.len());
    for c in text.chars() {
        result.push(if hiragana(c) {
            char::from_u32(c as u32 + 0x60).unwrap_or(c)
        } else {
            c
        });
    }
    Cow::Owned(result)
}

/// Kana match themselves. Each kanji run consumes at least one character.
/// Taking the earliest matching internal kana leaves every later match
/// available to the next run. Only the final kana must match the suffix.
pub fn align_reading(surface: &str, reading: &str) -> Option<Vec<String>> {
    let written = to_katakana(surface);
    let spoken = to_katakana(reading);
    let mut surface = written.as_ref();
    let mut reading = spoken.as_ref();
    let mut out = Vec::with_capacity(surface.chars().count());

    while !surface.is_empty() {
        let start = surface.find(is_kana).unwrap_or(surface.len());
        let (kanji, rest) = surface.split_at(start);
        let end = rest.find(|c| !is_kana(c)).unwrap_or(rest.len());
        let (kana, tail) = rest.split_at(end);
        if !kanji.is_empty() {
            let first = reading.chars().next()?.len_utf8();
            let gap = if tail.is_empty() {
                reading.strip_suffix(kana)?.len()
            } else {
                first + reading[first..].find(kana)?
            };
            if gap == 0 {
                return None;
            }
            split_over_kanji(&reading[..gap], kanji.chars().count(), &mut out);
            reading = &reading[gap..];
        }
        reading = reading.strip_prefix(kana)?;
        out.extend(kana.chars().map(|c| c.to_string()));
        surface = tail;
    }
    reading.is_empty().then_some(out)
}

/// A kanji run's reading shared out over its kanji, syllable by syllable,
/// so a word sung over several syllables gets a reading on each.
fn split_over_kanji(reading: &str, kanji: usize, out: &mut Vec<String>) {
    if kanji == 1 {
        out.push(reading.to_owned());
        return;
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
    for i in 0..kanji {
        out.push(reading[starts[i * count / kanji]..starts[(i + 1) * count / kanji]].to_owned());
    }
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
fn contracted(token: &ipadic::Entry, previous: Option<&str>) -> bool {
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
                gap.out = Cow::Borrowed("");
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

fn syllable_groups(cells: &[Cell], indices: &[usize], pieces: Vec<String>) -> Vec<(usize, String)> {
    let mut groups: Vec<(usize, String)> = Vec::new();
    for (&index, piece) in indices.iter().zip(pieces) {
        match groups.last_mut() {
            Some((first, text)) if cells[*first].owner == cells[index].owner => {
                text.push_str(&piece)
            }
            _ => groups.push((index, piece)),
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
    groups
}

fn aligned_pieces(surface: &str, kana: &str, count: usize) -> Vec<String> {
    align_reading(surface, kana).unwrap_or_else(|| {
        let mut pieces = vec![String::new(); count];
        pieces[0] = to_katakana(kana).into_owned();
        pieces
    })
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
    ipadic::with_tokens(&text, |tokens| {
        read_tokens(cells, &kept, &text, tokens, respelled, as_written);
    });
    for cell in cells.iter_mut() {
        if let Some(latin) = mark(cell.char)
            && cell.out.chars().eq([cell.char])
        {
            cell.out = Cow::Borrowed(latin);
        }
    }
}

fn read_tokens(
    cells: &mut [Cell],
    kept: &[usize],
    text: &str,
    tokens: &[Segment],
    respelled: bool,
    as_written: bool,
) {
    let mut byte = 0;
    let mut at = 0;
    let mut previous_pos = None;
    let mut previous_surface = None;
    // A small tsu that ends one token doubles the sound starting the next.
    let mut carried = false;
    for segment in tokens {
        let token = ipadic::entry(segment);
        // Segment offsets are absolute UTF-8 bytes. Only count characters
        // in gaps the segmenter omitted and the current borrowed surface.
        if byte < segment.byte_start {
            at += text[byte..segment.byte_start].chars().count();
        }
        byte = segment.byte_end;
        let end = at + token.surface.chars().count();
        let indices = &kept[at..end];
        at = end;
        let before = previous_pos.replace(token.pos);
        let surface = if respelled {
            Cow::Owned(indices.iter().map(|&i| cells[i].char).collect::<String>())
        } else {
            Cow::Borrowed(token.surface)
        };
        if !surface.chars().any(is_japanese) {
            carried = false;
            continue;
        }
        let particle = token.pos == "助詞";
        // Endings stay on their word: a verb's te-form or past tense.
        let attaches = ((token.pos == "助動詞" || token.pos_detail == "接続助詞")
            && before.is_some_and(|pos| ["動詞", "形容詞", "助動詞"].contains(&pos)))
            || token.pos_detail == "接尾"
            || contracted(&token, previous_surface);
        previous_surface = Some(token.surface);
        let kana = if as_written {
            token.reading.decode()
        } else {
            token.pronunciation.decode().or_else(|| token.reading.decode())
        };
        let kana = match kana.as_deref() {
            Some(kana) => kana,
            None if surface.chars().all(is_kana) => token.surface,
            None => {
                carried = false;
                continue;
            }
        };
        let kana = match (particle, surface.as_ref()) {
            (true, "は") => "ワ",
            (true, "へ") => "エ",
            _ => kana,
        };
        for &index in indices {
            cells[index].out = Cow::Borrowed("");
        }
        if !attaches {
            cells[indices[0]].start = true;
        }
        let spelling = Spelling {
            surface: &surface,
            particle,
            as_written,
        };
        carried = spelling.write(cells, indices, kana, carried);
    }
}

struct Spelling<'a> {
    surface: &'a str,
    particle: bool,
    as_written: bool,
}

impl Spelling<'_> {
    fn spell(&self, kana: &str) -> String {
        if self.particle && self.surface == "を" && self.as_written {
            return "wo".to_owned();
        }
        let mut romaji = kana_to_romaji(kana);
        if self.as_written && !romaji.is_ascii() {
            for (from, to) in MACRONS {
                if romaji.contains(from) {
                    romaji = romaji.replace(from, to);
                }
            }
        }
        romaji
    }

    /// Write the reading to the original timing cells. A final small tsu
    /// belongs to the next token, so return whether it needs to carry.
    fn write(&self, cells: &mut [Cell], indices: &[usize], kana: &str, carried: bool) -> bool {
        let split = second_word(self.surface).filter(|&offset| offset < indices.len());
        let first = indices[0];
        // When the entire token belongs to one syllable, alignment would
        // just split the reading and concatenate the same pieces again.
        if indices.iter().all(|&i| cells[i].owner == cells[first].owner) {
            let reading = to_katakana(kana);
            let romaji = if let Some(offset) = split {
                let pieces = aligned_pieces(self.surface, kana, indices.len());
                let head = self.spell(&pieces[..offset].concat());
                let tail = self.spell(&pieces[offset..].concat());
                format!("{head} {tail}")
            } else {
                let text = reading.strip_suffix('ッ').unwrap_or(&reading);
                if carried {
                    self.spell(&format!("ッ{text}"))
                } else {
                    self.spell(text)
                }
            };
            cells[first].out = romaji.into();
            return reading.ends_with('ッ');
        }

        let pieces = aligned_pieces(self.surface, kana, indices.len());
        let mut groups = syllable_groups(cells, indices, pieces);
        if carried {
            groups[0].1.insert(0, 'ッ');
        }
        let last = &mut groups.last_mut().unwrap().1;
        let carried = last.ends_with('ッ');
        if carried {
            last.pop();
        }
        let second = split.map(|offset| indices[offset]);
        for (index, kana) in groups {
            cells[index].out = self.spell(&kana).into();
            if Some(index) == second {
                cells[index].start = true;
            }
        }
        carried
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
