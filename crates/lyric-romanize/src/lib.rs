//! Lyric romanization as Spicy Lyrics does it (iPixelGalaxy/spicy-lyrics,
//! src/utils/Lyrics/ProcessLyrics.ts): the scripts present across the whole
//! song pick the converters, and each word or line runs through every one
//! whose letters it holds, in a fixed order. A song with kana is Japanese, so
//! its kanji read as Japanese, never as Chinese; Han text without kana is
//! Chinese (pinyin). Korean, Cyrillic and Greek have their own converters.
//! Romanization supplied with the lyrics always wins. Lyssna addition: any
//! other non-Latin letters, such as Arabic or Thai, fall back to a general
//! transliteration.
//!
//! A line arrives as pieces (its timed syllables, or the whole line); each
//! script reads the line as one text so words split over syllables keep their
//! reading, and the readings go back to the syllable each one starts in.

#[cfg(feature = "chinese")]
mod chinese;
mod cyrillic;
mod greek;
mod hebrew;
#[cfg(feature = "japanese")]
mod hepburn;
#[cfg(feature = "japanese")]
mod ipadic;
#[cfg(feature = "japanese")]
pub mod japanese;
mod korean;

pub use cyrillic::romanize_cyrillic_word;
pub use greek::romanize_greek;
pub use korean::{korean_syllables, romanize_korean};

use std::borrow::Cow;

use serde::{Deserialize, Serialize};
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};
use unicode_script::{Script, UnicodeScript};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SongScript {
    Japanese,
    Chinese,
    Korean,
    Cyrillic,
    Greek,
}

#[cfg(feature = "japanese")]
pub(crate) fn is_space(c: char) -> bool {
    js_space(c)
}

pub(crate) fn is_han(c: char) -> bool {
    c.script() == Script::Han
}

fn is_song_kana(c: char) -> bool {
    matches!(c, '\u{3041}'..='\u{3096}' | '\u{30A1}'..='\u{30FA}')
}

fn is_song_korean(c: char) -> bool {
    matches!(c,
        '가'..='\u{D7AF}' | '\u{1100}'..='\u{11FF}' | '\u{3130}'..='\u{318F}'
        | '\u{A960}'..='\u{A97F}' | '\u{D7B0}'..='\u{D7FF}')
}

fn is_greek(c: char) -> bool {
    matches!(c, '\u{0370}'..='\u{03FF}' | '\u{1F00}'..='\u{1FFF}')
}

fn is_song_cyrillic(c: char) -> bool {
    matches!(c, '\u{0400}'..='\u{052F}' | '\u{2DE0}'..='\u{2DFF}' | '\u{A640}'..='\u{A69F}')
}

fn is_cyrillic(c: char) -> bool {
    matches!(c, '\u{0400}'..='\u{052F}')
}

fn is_hangul(c: char) -> bool {
    matches!(c, '가'..='힣')
}

#[derive(Default)]
struct Scripts {
    kana: bool,
    han: bool,
    korean: bool,
    cyrillic: bool,
    ukrainian: bool,
    greek: bool,
}

/// Keep text boundaries so an isolated look-alike Cyrillic letter at the
/// end of one word cannot pair with the first letter of the next word.
fn detect_scripts<'a>(texts: impl IntoIterator<Item = &'a str>) -> Scripts {
    let mut found = Scripts::default();
    for text in texts {
        let mut previous_cyrillic = false;
        for c in text.chars() {
            if c.is_ascii() {
                previous_cyrillic = false;
                continue;
            }
            found.kana |= is_song_kana(c);
            if !found.kana && !found.han {
                found.han = is_han(c);
            }
            found.korean |= is_song_korean(c);
            found.greek |= is_greek(c);
            let cyrillic = is_song_cyrillic(c);
            found.cyrillic |= cyrillic && previous_cyrillic;
            previous_cyrillic = cyrillic;
            if cyrillic && !found.ukrainian {
                found.ukrainian = "іїєґІЇЄҐ".contains(c);
            }
        }
    }
    found
}

/// The scripts present across the song, in conversion order.
pub fn song_scripts<'a>(texts: impl IntoIterator<Item = &'a str>) -> Vec<SongScript> {
    let found = detect_scripts(texts);
    let mut scripts = Vec::new();
    if found.kana {
        scripts.push(SongScript::Japanese);
    } else if found.han {
        scripts.push(SongScript::Chinese);
    }
    if found.korean {
        scripts.push(SongScript::Korean);
    }
    if found.cyrillic {
        scripts.push(SongScript::Cyrillic);
    }
    if found.greek {
        scripts.push(SongScript::Greek);
    }
    scripts
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Readers {
    pub japanese: bool,
    pub as_written: bool,
    pub chinese: bool,
    pub ukrainian: bool,
}

pub(crate) struct Cell<'a> {
    pub char: char,
    pub owner: usize,
    /// Borrow unchanged characters and dictionary literals until a reader rewrites them.
    pub out: Cow<'a, str>,
    /// A new word starts here, so the reading gets a space before it.
    pub start: bool,
}

fn lower(c: char) -> char {
    c.to_lowercase().next().unwrap_or(c)
}

fn capitalised(latin: &str) -> String {
    let mut chars = latin.chars();
    chars
        .next()
        .map(|first| first.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
}

fn is_letter(c: char) -> bool {
    c.is_alphabetic() && !is_combining_mark(c)
}

/// Letters and marks outside the Latin script, which no reader handled.
fn is_foreign(c: char) -> bool {
    matches!(c, '\u{200C}' | '\u{200D}')
        || ((c.is_alphabetic() || is_combining_mark(c)) && c.script() != Script::Latin)
}

/// Any other non-Latin letters through a general transliteration; a run it
/// cannot read stays visible.
fn transliterate_rest(text: String) -> String {
    if text.is_ascii() {
        return text;
    }
    let mut out = String::new();
    let mut normal = String::new();
    let mut copied = 0;
    let mut start = None;
    for (at, c) in text.char_indices() {
        if is_foreign(c) {
            start.get_or_insert(at);
        } else if let Some(from) = start.take() {
            out.push_str(&text[copied..from]);
            append_transliteration(&text[from..at], &mut normal, &mut out);
            copied = at;
        }
    }
    if let Some(from) = start {
        out.push_str(&text[copied..from]);
        append_transliteration(&text[from..], &mut normal, &mut out);
    } else if copied == 0 {
        return text;
    } else {
        out.push_str(&text[copied..]);
    }
    out
}

fn append_transliteration(run: &str, normal: &mut String, out: &mut String) {
    use deunicode::AsciiChars;
    let start = out.len();
    if run.chars().any(is_letter) {
        normal.clear();
        normal.extend(run.nfc());
        for piece in normal.ascii_chars().flatten() {
            out.push_str(if out.len() == start { piece.trim_start() } else { piece });
        }
        out.truncate(start + out[start..].trim_end().len());
    }
    if start == out.len() {
        out.push_str(run);
    }
}

fn capitalize_first_letter(pieces: &mut [String]) {
    for text in pieces {
        if let Some((at, letter)) = text.char_indices().find(|&(_, c)| is_letter(c)) {
            if letter.is_ascii() {
                text[at..at + 1].make_ascii_uppercase();
            } else {
                text.replace_range(at..at + letter.len_utf8(), &letter.to_uppercase().to_string());
            }
            return;
        }
    }
}

/// Each piece of the line romanized, keeping the line's own spaces and
/// adding one where a read word starts.
pub fn romanize_pieces(pieces: &[&str], readers: Readers) -> Vec<String> {
    if pieces.iter().all(|piece| piece.is_ascii()) {
        return pieces.iter().map(|&piece| piece.to_owned()).collect();
    }
    let mut cells: Vec<Cell> = pieces
        .iter()
        .enumerate()
        .flat_map(|(owner, &piece)| {
            piece.char_indices().map(move |(at, c)| Cell {
                char: c,
                owner,
                out: Cow::Borrowed(&piece[at..at + c.len_utf8()]),
                start: false,
            })
        })
        .collect();
    if readers.japanese {
        #[cfg(feature = "japanese")]
        japanese::read(&mut cells, readers.as_written);
    } else if readers.chinese {
        #[cfg(feature = "chinese")]
        chinese::read(&mut cells);
    }
    korean::read(&mut cells);
    cyrillic::read(&mut cells, readers.ukrainian);
    greek::read(&mut cells);
    hebrew::read(&mut cells);
    let mut out = vec![String::new(); pieces.len()];
    let mut emitted_ends_word = false;
    let mut emitted: Option<char> = None;
    for cell in &cells {
        let text = cell.out.as_ref();
        let piece = &mut out[cell.owner];
        if cell.start
            && emitted_ends_word
            && !text.is_empty()
            && !text.chars().next().is_some_and(char::is_whitespace)
        {
            piece.push(' ');
        }
        if let Some(last) = text.chars().last() {
            // No space goes between an opening quote and the word it opens.
            let opens = "(「『[“‘".contains(last)
                || (last == '"' && emitted.is_none_or(char::is_whitespace));
            emitted_ends_word = !last.is_whitespace() && !opens;
            emitted = Some(last);
        }
        piece.push_str(text);
    }
    // A line that starts with a romanized word starts with a capital.
    if let Some(first) = cells.iter().find(|cell| is_letter(cell.char))
        && !first.out.chars().eq([first.char])
    {
        capitalize_first_letter(&mut out);
    }
    out.into_iter().map(transliterate_rest).collect()
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct Word {
    pub text: String,
    pub start_ms: f64,
    pub end_ms: f64,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct Line {
    pub text: String,
    #[serde(default)]
    pub romanization: String,
    /// The supplied romanization timed piece by piece; a word may hold several.
    #[serde(default)]
    pub romanization_words: Vec<Word>,
    #[serde(default)]
    pub words: Vec<Word>,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct RomanizedWord {
    pub text: String,
    pub start_ms: f64,
    pub end_ms: f64,
    /// The source word this one keeps its other details from.
    pub from: Option<usize>,
    pub estimated: bool,
}

#[derive(Clone, Debug, Default, Serialize, PartialEq)]
pub struct RomanizedLine {
    pub text: String,
    pub words: Vec<RomanizedWord>,
}

#[derive(Clone, Copy, Debug, Deserialize)]
pub struct Options {
    /// Japanese spelled as romanized lyrics usually are: kyou, koohii, wa.
    #[serde(default = "yes")]
    pub romaji_as_written: bool,
}

fn yes() -> bool {
    true
}

impl Default for Options {
    fn default() -> Self {
        Self {
            romaji_as_written: true,
        }
    }
}

/// JavaScript's Math.round, so estimated timing matches the web view's.
fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

fn romanize_item(text: &str, readers: Readers) -> String {
    if text.is_ascii() {
        return text.to_owned();
    }
    romanize_pieces(&[text], readers).remove(0)
}

/// The provider reads each syllable separately and joins the readings with
/// single spaces, empty for syllables it left unread. When the pieces match
/// the syllables one to one, each reading keeps its syllable's own timing.
fn per_syllable(line: &Line) -> Option<Vec<&str>> {
    if line.words.len() < 2 {
        return None;
    }
    let parts: Vec<&str> = line.romanization.split(' ').collect();
    (parts.len() == line.words.len()).then_some(parts)
}

/// Words separated by spaces, each keeping the spaces before it.
fn spaced_units(text: &str) -> Vec<String> {
    let mut units = Vec::new();
    let mut current = String::new();
    let mut seen = false;
    for c in text.chars() {
        if c.is_whitespace() && seen {
            units.push(std::mem::take(&mut current));
            seen = false;
        }
        current.push(c);
        seen |= !c.is_whitespace();
    }
    if seen {
        units.push(current);
    }
    units
}

/// Prefer authored word spans. Otherwise mark a line-wide allocation estimated.
fn supplied_words(line: &Line, text: &str) -> Vec<RomanizedWord> {
    if line.words.is_empty() {
        return Vec::new();
    }
    let units = spaced_units(text);
    let sizes =
        word_group_sizes(line.words.iter().map(|word| word.text.as_str()));
    if sizes.len() == units.len() {
        let mut first = 0;
        return sizes
            .iter()
            .zip(units)
            .map(|(&size, text)| {
                let group = &line.words[first..first + size];
                let word = RomanizedWord {
                    text,
                    start_ms: group
                        .iter()
                        .map(|word| word.start_ms)
                        .fold(f64::INFINITY, f64::min),
                    end_ms: group
                        .iter()
                        .map(|word| word.end_ms)
                        .fold(f64::NEG_INFINITY, f64::max),
                    from: Some(first),
                    estimated: false,
                };
                first += size;
                word
            })
            .collect();
    }
    let start = line
        .words
        .iter()
        .map(|word| word.start_ms)
        .fold(f64::INFINITY, f64::min);
    let end = line
        .words
        .iter()
        .map(|word| word.end_ms)
        .fold(f64::NEG_INFINITY, f64::max);
    let weights: Vec<f64> = units
        .iter()
        .map(|unit| unit.trim().chars().count().max(1) as f64)
        .collect();
    let total: f64 = weights.iter().sum();
    let mut used = 0.0;
    let count = units.len();
    units
        .into_iter()
        .enumerate()
        .map(|(index, text)| {
            let from = start + js_round((end - start) * used / total);
            used += weights[index];
            RomanizedWord {
                text,
                start_ms: from,
                end_ms: if index == count - 1 {
                    end
                } else {
                    start + js_round((end - start) * used / total)
                },
                from: None,
                estimated: true,
            }
        })
        .collect()
}

impl RomanizedLine {
    fn from_words(words: Vec<RomanizedWord>) -> Self {
        let mut text = String::with_capacity(words.iter().map(|word| word.text.len()).sum());
        for word in &words {
            text.push_str(&word.text);
        }
        Self { text, words }
    }
}

/// A reading can have several timed pieces for one source word. Advance
/// through chronological inputs once. Keep the last qualifying source in
/// original order when a provider supplies overlapping or unsorted times.
fn timed_reading(words: &[Word], pieces: Vec<Word>) -> RomanizedLine {
    let ordered = words.is_sorted_by(|a, b| a.start_ms <= b.start_ms);
    let forward = ordered && pieces.is_sorted_by(|a, b| a.start_ms <= b.start_ms);
    let mut next = 0;
    let readings = pieces
        .into_iter()
        .map(|piece| {
            let limit = piece.start_ms + 1.0;
            let from = if words.is_empty() {
                None
            } else if forward {
                while next < words.len() && words[next].start_ms <= limit {
                    next += 1;
                }
                Some(next.saturating_sub(1))
            } else if ordered {
                let end = words.partition_point(|word| word.start_ms <= limit);
                Some(end.saturating_sub(1))
            } else {
                Some(words.iter().rposition(|word| word.start_ms <= limit).unwrap_or(0))
            };
            RomanizedWord {
                text: piece.text,
                start_ms: piece.start_ms,
                end_ms: piece.end_ms,
                from,
                estimated: false,
            }
        })
        .collect();
    RomanizedLine::from_words(readings)
}

fn matches_words(mut text: &str, words: &[Word]) -> bool {
    for word in words {
        let Some(rest) = text.strip_prefix(&word.text) else {
            return false;
        };
        text = rest;
    }
    text.is_empty()
}

fn romanize_line(line: Line, readers: Readers) -> Option<RomanizedLine> {
    if !line.romanization_words.is_empty() {
        return Some(timed_reading(&line.words, line.romanization_words));
    }
    let authored = line.romanization.trim();
    if !authored.is_empty() {
        if let Some(syllables) = per_syllable(&line) {
            let texts: Vec<String> = line
                .words
                .iter()
                .zip(&syllables)
                .map(|(word, syllable)| {
                    let reading = syllable.trim();
                    romanize_item(
                        if reading.is_empty() {
                            word.text.trim()
                        } else {
                            reading
                        },
                        readers,
                    )
                })
                .collect();
            let words: Vec<RomanizedWord> = line
                .words
                .iter()
                .enumerate()
                .map(|(index, word)| {
                    let text = texts[index].trim();
                    // Readings stand apart as the provider's line did;
                    // untouched syllables keep their own joins.
                    let spaced = index > 0
                        && (word.text.starts_with(char::is_whitespace)
                            || text != word.text.trim()
                            || texts[index - 1].trim() != line.words[index - 1].text.trim());
                    RomanizedWord {
                        text: if spaced {
                            format!(" {text}")
                        } else {
                            text.to_owned()
                        },
                        start_ms: word.start_ms,
                        end_ms: word.end_ms,
                        from: Some(index),
                        estimated: false,
                    }
                })
                .collect();
            return Some(RomanizedLine::from_words(words));
        }
        let supplied = romanize_item(authored, readers);
        return Some(RomanizedLine {
            words: supplied_words(&line, &supplied),
            text: supplied,
        });
    }
    // The whole line is read at once so a word split over syllables keeps
    // its reading.
    if line.words.is_empty() {
        if line.text.is_ascii() {
            return None;
        }
        let text = romanize_item(&line.text, readers);
        return (text != line.text).then_some(RomanizedLine {
            text,
            words: Vec::new(),
        });
    }
    if line.text.is_ascii() && matches_words(&line.text, &line.words) {
        return None;
    }
    let pieces: Vec<&str> = line.words.iter().map(|word| word.text.as_str()).collect();
    let texts = romanize_pieces(&pieces, readers);
    if texts == pieces && matches_words(&line.text, &line.words) {
        return None;
    }
    let words: Vec<RomanizedWord> = line
        .words
        .iter()
        .zip(texts)
        .enumerate()
        .map(|(index, (word, text))| RomanizedWord {
            text,
            start_ms: word.start_ms,
            end_ms: word.end_ms,
            from: Some(index),
            estimated: false,
        })
        .collect();
    Some(RomanizedLine::from_words(words))
}

/// Each line romanized, or None where it reads the same: supplied
/// romanization first, then the song's converters over each word (or each
/// line without word timing).
fn romanize_lines(
    lines: Vec<Line>,
    options: Options,
) -> Result<Vec<Option<RomanizedLine>>, SongScript> {
    // As in the fork, no reader loads when the lyrics bring every reading.
    let readers = if lines
        .iter()
        .all(|line| !line.romanization.trim().is_empty())
    {
        Readers::default()
    } else {
        let scripts = detect_scripts(lines.iter().flat_map(|line| {
            std::iter::once(line.text.as_str()).chain(line.words.iter().map(|word| word.text.as_str()))
        }));
        Readers {
            japanese: scripts.kana,
            as_written: options.romaji_as_written,
            chinese: scripts.han && !scripts.kana,
            ukrainian: scripts.ukrainian,
        }
    };
    // The worker can only guess which dictionary to fetch. Ask for
    // the right one before doing any work on the individual lines.
    if readers.japanese && !cfg!(feature = "japanese") {
        return Err(SongScript::Japanese);
    }
    if readers.chinese && !cfg!(feature = "chinese") {
        return Err(SongScript::Chinese);
    }
    Ok(lines.into_iter().map(|line| romanize_line(line, readers)).collect())
}

pub fn js_space(c: char) -> bool {
    c.is_whitespace() || c == '\u{FEFF}'
}

pub fn word_group_sizes<'a>(texts: impl IntoIterator<Item = &'a str>) -> Vec<usize> {
    let mut sizes: Vec<usize> = Vec::new();
    let mut previous_ends_spaced = true;
    for text in texts {
        let joins = !sizes.is_empty()
            && !text.chars().next().is_some_and(js_space)
            && !previous_ends_spaced;
        if joins {
            *sizes.last_mut().unwrap_or(&mut 0) += 1;
        } else {
            sizes.push(1);
        }
        previous_ends_spaced = text.chars().last().is_some_and(js_space);
    }
    sizes
}

mod wasm;
