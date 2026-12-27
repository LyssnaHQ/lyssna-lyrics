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
    compact(&out)?;
    Ok(())
}

#[cfg(feature = "japanese")]
fn compact(out: &std::path::Path) -> std::io::Result<()> {
    use std::{collections::BTreeMap, fs};
    let dir = out.join("lindera-ipadic");
    let words = fs::read(dir.join("dict.words"))?;
    let offsets = fs::read(dir.join("dict.wordsidx"))?;
    let mut alphabet = BTreeMap::new();
    let mut categories = BTreeMap::new();
    let mut readings = Vec::new();
    let mut blocks = Vec::new();

    // A row stores a category, two character counts and one byte per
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
        readings.push(*categories.entry((pos, detail)).or_insert(next));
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
    fs::write(out.join("kana.bin"), readings)?;
    fs::write(out.join("blocks.bin"), blocks)?;
    fs::write(
        out.join("ipadic.rs"),
        format!("const ALPHABET: &[char] = &{chars:?};\nconst TAGS: &[(&str, &str)] = &{tags:?};\n"),
    )
}
