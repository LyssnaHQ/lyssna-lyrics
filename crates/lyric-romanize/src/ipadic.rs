//! The segmenter still uses IPADIC's original trie, costs and unknown
//! word rules. Read the four lyric fields directly by system word ID.

use std::{borrow::Cow, cell::RefCell};
use lindera_segmenter::{
    LinderaResult,
    mode::Mode,
    segmenter::Segmenter,
    token::Token,
    worker::SegmentWorker,
    dictionary::{
        Dictionary, Metadata,
        core::{
            character_definition::CharacterDefinition,
            connection_cost_matrix::ConnectionCostMatrix,
            prefix_dictionary::PrefixDictionary,
            unknown_dictionary::UnknownDictionary,
        },
    },
};

include!(concat!(env!("OUT_DIR"), "/ipadic.rs"));

macro_rules! data {
    ($name:literal) => {
        &include_bytes!(concat!(env!("OUT_DIR"), "/lindera-ipadic/", $name))[..]
    };
}

const CONTEXTS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/contexts.bin"));

/// Restore Lindera's original record layout once, when the reader loads.
fn prefix_tables() -> (Vec<u8>, Vec<u8>) {
    let counts = include_bytes!(concat!(env!("OUT_DIR"), "/counts.bin"));
    let costs = include_bytes!(concat!(env!("OUT_DIR"), "/costs.bin"));
    let mut offsets = Vec::with_capacity(4 * (counts.len() + 1));
    let mut offset = 0u32;
    offsets.extend_from_slice(&offset.to_le_bytes());
    for &count in counts {
        offset += count as u32;
        offsets.extend_from_slice(&offset.to_le_bytes());
    }
    let mut records = vec![0; offset as usize * 10];
    for (i, record) in records.chunks_exact_mut(10).enumerate() {
        let context = &CONTEXTS[i * 2..i * 2 + 2];
        record[..4].copy_from_slice(&(i as u32).to_le_bytes());
        record[4..6].copy_from_slice(&costs[i * 2..i * 2 + 2]);
        record[6..8].copy_from_slice(context);
        record[8..10].copy_from_slice(context);
    }
    (offsets, records)
}

fn load() -> LinderaResult<Dictionary> {
    let metadata = Metadata::load(data!("metadata.json"))?;
    metadata.validate_format_version()?;
    let (offsets, records) = prefix_tables();
    let prefix = PrefixDictionary::load(
        data!("dict.trie"),
        offsets,
        records,
        &[][..],
        &[][..],
    )?;
    Ok(Dictionary {
        prefix_dictionary: prefix.into(),
        connection_cost_matrix: ConnectionCostMatrix::load(data!("matrix.mtx"))?.into(),
        character_definition: CharacterDefinition::load(data!("char_def.bin"))?.into(),
        unknown_dictionary: UnknownDictionary::load(data!("unk.bin"))?.into(),
        metadata: metadata.into(),
    })
}

// A worker owns the lattice and scratch space for one dictionary. Reuse
// them across lines. Lindera shrinks them after unusually large inputs.
thread_local! {
    static WORKER: RefCell<Option<SegmentWorker>> = RefCell::new(
        load()
            .ok()
            .map(|dict| Segmenter::new(Mode::Normal, dict, None).into_worker())
    );
}

pub(crate) fn with_tokens<T: Default>(text: &str, visit: impl FnOnce(&[Token]) -> T) -> T {
    WORKER.with_borrow_mut(|worker| {
        let Some(worker) = worker else {
            return T::default();
        };
        let Ok(tokens) = worker.segment(text) else {
            return T::default();
        };
        visit(&tokens)
    })
}

pub(crate) enum Reading<'a> {
    Packed(&'static [u8]),
    Text(&'a str),
}

impl<'a> Reading<'a> {
    pub fn decode(&self) -> Option<Cow<'a, str>> {
        let text = match self {
            Self::Text(text) => Cow::Borrowed(*text),
            Self::Packed(bytes) => {
                let mut kana = String::with_capacity(3 * bytes.len());
                kana.extend(bytes.iter().map(|&i| ALPHABET[i as usize]));
                Cow::Owned(kana)
            }
        };
        (!text.is_empty() && text != "*").then_some(text)
    }
}

/// Borrow the segmenter's surface and tags. The reader only decodes the
/// chosen spelling, and can skip both spellings for non-Japanese text.
pub(crate) struct Entry<'a> {
    pub surface: &'a str,
    pub pos: &'a str,
    pub pos_detail: &'a str,
    pub reading: Reading<'a>,
    pub pronunciation: Reading<'a>,
}

pub(crate) fn entry<'a>(token: &'a Token) -> Entry<'a> {
    let surface = token.surface.as_ref();
    let id = token.word_id.id() as usize;
    if token.word_id.is_unknown() {
        let mut fields = token
            .dictionary
            .unknown_word_details_iter(id)
            .map(|value| if value == "*" { "" } else { value });
        return Entry {
            surface,
            pos: fields.next().unwrap_or_default(),
            pos_detail: fields.next().unwrap_or_default(),
            reading: Reading::Text(fields.nth(5).unwrap_or_default()),
            pronunciation: Reading::Text(fields.next().unwrap_or_default()),
        };
    }
    // Only a system dictionary is installed. There are no user word IDs.
    const TAG_IDS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/tags.bin"));
    const BLOCKS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/blocks.bin"));
    const ROWS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/kana.bin"));

    let block = id / 16 * 4;
    let start = u32::from_le_bytes(BLOCKS[block..block + 4].try_into().unwrap());
    let mut row = &ROWS[start as usize..];
    for _ in 0..id % 16 {
        row = &row[2 + row[0] as usize + row[1] as usize..];
    }
    let context = u16::from_le_bytes([CONTEXTS[id * 2], CONTEXTS[id * 2 + 1]]);
    let (pos, detail) = TAGS[TAG_IDS[context as usize] as usize];
    let end = 2 + row[0] as usize;
    let reading = &row[2..end];
    let pronunciation = if row[1] == 0 {
        reading
    } else {
        &row[end..end + row[1] as usize]
    };
    Entry {
        surface,
        pos,
        pos_detail: detail,
        reading: Reading::Packed(reading),
        pronunciation: Reading::Packed(pronunciation),
    }
}
