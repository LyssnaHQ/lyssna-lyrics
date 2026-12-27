//! Match supplied readings to source timing. Prefer explicit timestamps,
//! then syllable or word matches, and estimate only as a last resort.

use crate::{Readers, RomanizedLine, RomanizedWord, Word, romanize_item, word_group_sizes};

/// A reading can have several timed pieces for one source word. Advance
/// through chronological inputs once. Keep the last qualifying source in
/// original order when a provider supplies overlapping or unsorted times.
pub(crate) fn timed(mut words: Vec<Word>, pieces: Vec<Word>) -> RomanizedLine {
    // Each suffix qualifies exactly when its earliest start qualifies.
    // Its last qualifying index is the original last match. Reuse the
    // consumed source words to make these times monotonic without sorting.
    let mut earliest = f64::INFINITY;
    for word in words.iter_mut().rev() {
        if word.start_ms > earliest {
            word.start_ms = earliest;
        } else {
            earliest = word.start_ms;
        }
    }
    let forward = pieces.is_sorted_by(|a, b| a.start_ms <= b.start_ms);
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
            } else {
                let end = words.partition_point(|word| word.start_ms <= limit);
                Some(end.saturating_sub(1))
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

pub(crate) fn read(words: &[Word], reading: String, readers: Readers) -> RomanizedLine {
    // Keep empty fields. Providers leave a gap for an unread syllable.
    if words.len() > 1 && reading.split(' ').count() == words.len() {
        return syllables(words, &reading, readers);
    }
    let trimmed = reading.trim();
    let text = if trimmed.len() == reading.len() && reading.is_ascii() {
        reading
    } else {
        romanize_item(trimmed, readers).into_owned()
    };
    RomanizedLine {
        words: supplied_words(words, &text),
        text,
    }
}

fn syllables(words: &[Word], reading: &str, readers: Readers) -> RomanizedLine {
    let mut previous_changed = false;
    let mut result = Vec::with_capacity(words.len());
    for (index, (word, part)) in words.iter().zip(reading.split(' ')).enumerate() {
        let original = word.text.trim();
        let part = part.trim();
        let source = if part.is_empty() { original } else { part };
        let converted = romanize_item(source, readers);
        let text = converted.trim();
        let changed = text != original;
        // Readings stand apart. Untouched syllables keep their own joins.
        let spaced = index > 0
            && (previous_changed || changed || word.text.starts_with(char::is_whitespace));
        previous_changed = changed;
        let text = if spaced {
            let mut spaced = String::with_capacity(text.len() + 1);
            spaced.push(' ');
            spaced.push_str(text);
            spaced
        } else if text.len() == converted.len() {
            converted.into_owned()
        } else {
            text.to_owned()
        };
        result.push(RomanizedWord {
            text,
            start_ms: word.start_ms,
            end_ms: word.end_ms,
            from: Some(index),
            estimated: false,
        });
    }
    RomanizedLine::from_words(result)
}

/// Keep leading spaces with each word. Count only non-space characters
/// towards its share of an estimated time interval.
fn spaced_units(text: &str) -> Vec<(&str, usize)> {
    let mut units = Vec::new();
    let mut start = 0;
    let mut weight = 0;
    for (index, c) in text.char_indices() {
        if !c.is_whitespace() {
            weight += 1;
        } else if weight > 0 {
            units.push((&text[start..index], weight));
            start = index;
            weight = 0;
        }
    }
    if weight > 0 {
        units.push((&text[start..], weight));
    }
    units
}

fn span(words: &[Word]) -> (f64, f64) {
    let mut start = f64::INFINITY;
    let mut end = f64::NEG_INFINITY;
    for word in words {
        start = start.min(word.start_ms);
        end = end.max(word.end_ms);
    }
    (start, end)
}

/// JavaScript's Math.round, so estimated timing matches the web view's.
fn js_round(value: f64) -> f64 {
    (value + 0.5).floor()
}

fn supplied_words(words: &[Word], text: &str) -> Vec<RomanizedWord> {
    if words.is_empty() {
        return Vec::new();
    }
    let units = spaced_units(text);
    if units.is_empty() {
        return Vec::new();
    }
    let sizes = word_group_sizes(words.iter().map(|word| word.text.as_str()));
    if sizes.len() == units.len() {
        let mut first = 0;
        return sizes
            .into_iter()
            .zip(units)
            .map(|(size, (text, _))| {
                let (start_ms, end_ms) = span(&words[first..first + size]);
                let from = Some(first);
                first += size;
                RomanizedWord {
                    text: text.to_owned(),
                    start_ms,
                    end_ms,
                    from,
                    estimated: false,
                }
            })
            .collect();
    }

    let (start, end) = span(words);
    let total: usize = units.iter().map(|(_, weight)| weight).sum();
    let mut used = 0;
    let boundary = |used| start + js_round((end - start) * used as f64 / total as f64);
    let mut next = boundary(0);
    units
        .into_iter()
        .map(|(text, weight)| {
            let start_ms = next;
            used += weight;
            next = if used == total { end } else { boundary(used) };
            RomanizedWord {
                text: text.to_owned(),
                start_ms,
                end_ms: next,
                from: None,
                estimated: true,
            }
        })
        .collect()
}
