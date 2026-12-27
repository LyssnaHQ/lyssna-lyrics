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

pub(crate) fn load() -> LinderaResult<Dictionary> {
    let metadata = Metadata::load(data!("metadata.json"))?;
    metadata.validate_format_version()?;
    let prefix = PrefixDictionary::load(
        data!("dict.trie"),
        data!("dict.valsidx"),
        data!("dict.vals"),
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
    const BLOCKS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/blocks.bin"));
    const ROWS: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/kana.bin"));

    let block = id / 16 * 4;
    let start = u32::from_le_bytes(BLOCKS[block..block + 4].try_into().unwrap());
    let mut row = &ROWS[start as usize..];
    for _ in 0..id % 16 {
        row = &row[3 + row[1] as usize + row[2] as usize..];
    }
    let (pos, detail) = TAGS[row[0] as usize];
    let end = 3 + row[1] as usize;
    let reading = kana(&row[3..end]);
    let pronunciation = if row[2] == 0 {
        reading.clone()
    } else {
        kana(&row[end..end + row[2] as usize])
    };
    Token {
        surface,
        pos: pos.to_string(),
        pos_detail: detail.to_string(),
        reading,
        pronunciation,
    }
}
