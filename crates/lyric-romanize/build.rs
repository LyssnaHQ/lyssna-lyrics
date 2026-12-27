//! Compile only the IPADIC fields the lyrics reader uses. The schema,
//! published dictionary pin and source fallback match lindera-ipadic 7.0.0.

#[cfg(not(feature = "japanese"))]
fn main() {}

#[cfg(feature = "japanese")]
fn main() -> Result<(), Box<dyn std::error::Error>> {
    use lindera_dictionary::assets::{ArchiveLayout, FetchParams, build_embedded_dictionary};
    use std::path::PathBuf;

    let params = FetchParams {
        file_name: "mecab-ipadic-2.7.0-20250920.tar.gz",
        input_dir: "mecab-ipadic-2.7.0-20250920",
        archive_layout: ArchiveLayout::TopDirectory,
        src_subdir: None,
        output_dir: "lindera-ipadic",
        dummy_input: "_,0,0,-1000,*,*,*,*,*,*,*,*,*\n",
        download_urls: &["https://Lindera.dev/mecab-ipadic-2.7.0-20250920.tar.gz"],
        sha256: "a7ba9f645ffe7094e56ae1c4a81d100df8fbb1e28bbe1792622e9728e162db3d",
    };
    build_embedded_dictionary(true, params)?;
    let out = PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    let contexts = compact_entries(&out)?;
    compact_readings(&out, &contexts)?;
    Ok(())
}

#[cfg(feature = "japanese")]
fn compact_entries(out: &std::path::Path) -> std::io::Result<Vec<u16>> {
    use std::fs;
    let dir = out.join("lindera-ipadic");
    let entries = fs::read(dir.join("dict.vals"))?;
    let index = fs::read(dir.join("dict.valsidx"))?;
    assert_eq!(entries.len() % 10, 0);
    assert_eq!(index.len() % 4, 0);

    // Word IDs are consecutive, and IPADIC uses the same context on both
    // sides. Keep only the cost and context, grouped by column for gzip.
    let mut costs = Vec::new();
    let mut contexts = Vec::new();
    let mut ids = Vec::new();
    for (id, entry) in entries.chunks_exact(10).enumerate() {
        assert_eq!(entry[..4], u32::try_from(id).unwrap().to_le_bytes());
        assert_eq!(entry[6..8], entry[8..10]);
        costs.extend_from_slice(&entry[4..6]);
        contexts.extend_from_slice(&entry[6..8]);
        ids.push(u16::from_le_bytes([entry[6], entry[7]]));
    }
    // One byte per surface instead of a four-byte prefix sum.
    let mut counts = Vec::new();
    let mut previous = 0;
    assert_eq!(index[..4], [0; 4]);
    for offset in index[4..].chunks_exact(4) {
        let next = u32::from_le_bytes(offset.try_into().unwrap());
        counts.push(u8::try_from(next.checked_sub(previous).unwrap()).unwrap());
        previous = next;
    }
    assert_eq!(previous as usize, ids.len());
    fs::write(out.join("counts.bin"), counts)?;
    fs::write(out.join("costs.bin"), costs)?;
    fs::write(out.join("contexts.bin"), contexts)?;
    Ok(ids)
}

#[cfg(feature = "japanese")]
fn compact_readings(out: &std::path::Path, contexts: &[u16]) -> std::io::Result<()> {
    use std::{collections::BTreeMap, fs};
    let dir = out.join("lindera-ipadic");
    let words = fs::read(dir.join("dict.words"))?;
    let offsets = fs::read(dir.join("dict.wordsidx"))?;
    let mut alphabet = BTreeMap::new();
    let mut categories = BTreeMap::new();
    let mut by_context = BTreeMap::new();
    assert_eq!(offsets.len(), contexts.len() * 4);
    let mut readings = Vec::new();
    let mut blocks = Vec::new();

    // A row stores two character counts and one byte per
    // character. Empty pronunciation means it is identical to the reading.
    // Index every 16th row to bound lookups without a full offset table.
    for (i, offset) in offsets.chunks_exact(4).enumerate() {
        let at = u32::from_le_bytes(offset.try_into().unwrap()) as usize;
        let len = u32::from_le_bytes(words[at..at + 4].try_into().unwrap()) as usize;
        let fields = std::str::from_utf8(&words[at + 4..at + 4 + len]).unwrap();
        let [pos, detail, _, _, _, _, _, reading, pronunciation] =
            fields.split('\0').collect::<Vec<_>>().try_into().expect("IPADIC schema changed");
        if i % 16 == 0 {
            blocks.extend_from_slice(&u32::try_from(readings.len()).unwrap().to_le_bytes());
        }
        let pos = if pos == "*" { "" } else { pos };
        let detail = if detail == "*" { "" } else { detail };
        let next = u8::try_from(categories.len()).unwrap();
        // Each IPADIC context has exactly one pair of part-of-speech tags.
        let tag = *categories.entry((pos, detail)).or_insert(next);
        assert_eq!(*by_context.entry(contexts[i]).or_insert(tag), tag);
        let pronunciation = if pronunciation == reading { "" } else { pronunciation };
        for text in [reading, pronunciation] {
            readings.push(u8::try_from(text.chars().count()).unwrap());
        }
        for c in reading.chars().chain(pronunciation.chars()) {
            let next = u8::try_from(alphabet.len()).unwrap();
            readings.push(*alphabet.entry(c).or_insert(next));
        }
    }

    let mut chars = vec![' '; alphabet.len()];
    for (c, i) in alphabet {
        chars[i as usize] = c;
    }
    let mut tags = vec![("", ""); categories.len()];
    for (pair, i) in categories {
        tags[i as usize] = pair;
    }
    let mut tag_ids = vec![0; *contexts.iter().max().unwrap_or(&0) as usize + 1];
    for (context, tag) in by_context {
        tag_ids[context as usize] = tag;
    }
    fs::write(out.join("tags.bin"), tag_ids)?;
    fs::write(out.join("kana.bin"), readings)?;
    fs::write(out.join("blocks.bin"), blocks)?;
    fs::write(
        out.join("ipadic.rs"),
        format!("const ALPHABET: &[char] = &{chars:?};\nconst TAGS: &[(&str, &str)] = &{tags:?};\n"),
    )
}
