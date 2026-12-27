//! The segmenter still uses IPADIC's original trie, costs and unknown
//! word rules. Read the four lyric fields directly by system word ID.

use crate::japanese::Token;
use lindera_segmenter::{
    LinderaResult,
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

pub(crate) fn load() -> LinderaResult<Dictionary> {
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

fn kana(bytes: &[u8]) -> Option<String> {
    let text: String = bytes.iter().map(|&i| ALPHABET[i as usize]).collect();
    (!text.is_empty() && text != "*").then_some(text)
}

pub(crate) fn token(surface: String, id: usize) -> Token {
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
    let reading = kana(&row[2..end]);
    let pronunciation = if row[1] == 0 {
        reading.clone()
    } else {
        kana(&row[end..end + row[1] as usize])
    };
    Token {
        surface,
        pos: pos.to_string(),
        pos_detail: detail.to_string(),
        reading,
        pronunciation,
    }
}
