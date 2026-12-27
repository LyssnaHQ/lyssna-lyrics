//! Russian and Ukrainian spelling across timed syllable boundaries.

use crate::{Cell, is_cyrillic, lower};

fn russian(c: char) -> Option<&'static str> {
    Some(match c {
        'а' => "a",
        'б' => "b",
        'в' => "v",
        'г' => "g",
        'д' => "d",
        'е' => "e",
        'ё' => "yo",
        'ж' => "zh",
        'з' => "z",
        'и' => "i",
        'й' => "y",
        'к' => "k",
        'л' => "l",
        'м' => "m",
        'н' => "n",
        'о' => "o",
        'п' => "p",
        'р' => "r",
        'с' => "s",
        'т' => "t",
        'у' => "u",
        'ф' => "f",
        'х' => "kh",
        'ц' => "ts",
        'ч' => "ch",
        'ш' => "sh",
        'щ' => "shch",
        'ъ' => "",
        'ы' => "y",
        'ь' => "",
        'э' => "e",
        'ю' => "yu",
        'я' => "ya",
        'ђ' => "dj",
        'ј' => "j",
        'љ' => "lj",
        'њ' => "nj",
        'ћ' => "c",
        'џ' => "dz",
        'ѓ' => "gj",
        'ќ' => "kj",
        'ѕ' => "dz",
        'ў' => "w",
        _ => return None,
    })
}

fn ukrainian(c: char) -> Option<&'static str> {
    match c {
        'г' => Some("h"),
        'ґ' => Some("g"),
        'и' => Some("y"),
        'і' => Some("i"),
        'ї' => Some("yi"),
        'є' => Some("ye"),
        '\'' | '’' => Some(""),
        _ => russian(c),
    }
}

// Ukrainian spells these differently inside a word than at its start.
fn ukrainian_inside(c: char) -> Option<&'static str> {
    match c {
        'ї' => Some("i"),
        'є' => Some("ie"),
        'й' => Some("i"),
        'ю' => Some("iu"),
        'я' => Some("ia"),
        _ => None,
    }
}

struct Word {
    ukrainian: bool,
    previous: Option<char>,
    uppercase: bool,
}

impl Word {
    fn new(ukrainian: bool) -> Self {
        Self {
            ukrainian,
            previous: None,
            uppercase: true,
        }
    }

    fn sound(&self, low: char) -> Option<&'static str> {
        if !self.ukrainian {
            return russian(low);
        }
        if self.previous == Some('з') && low == 'г' {
            return Some("gh");
        }
        if self.previous.is_some() {
            if let Some(inside) = ukrainian_inside(low) {
                return Some(inside);
            }
        }
        ukrainian(low)
    }

    // Casing belongs to the prefix through this syllable. A lowercase
    // letter later in the word must not change already emitted initials.
    fn read_part(&mut self, letters: impl Iterator<Item = char> + Clone) -> String {
        self.uppercase = self.uppercase && letters.clone().all(|c| c.to_uppercase().eq([c]));
        let shouting =
            self.uppercase && (self.previous.is_some() || letters.clone().nth(1).is_some());
        let mut out = String::with_capacity(letters.size_hint().0);
        for letter in letters {
            let low = lower(letter);
            match self.sound(low) {
                Some(latin) if letter == low => out.push_str(latin),
                Some(latin) if shouting => out.extend(latin.chars().map(|c| c.to_ascii_uppercase())),
                Some(latin) => {
                    let mut chars = latin.chars();
                    if let Some(first) = chars.next() {
                        out.push(first.to_ascii_uppercase());
                        out.push_str(chars.as_str());
                    }
                }
                None if letter == low => out.push(letter),
                None => out.extend(letter.to_uppercase()),
            }
            self.previous = Some(low);
        }
        out
    }
}

pub fn romanize_cyrillic_word(word: &str, is_ukrainian: bool) -> String {
    Word::new(is_ukrainian).read_part(word.chars())
}

pub(crate) fn read(cells: &mut [Cell], is_ukrainian: bool) {
    let letter = |c: char| is_cyrillic(c) || (is_ukrainian && matches!(c, '\'' | '’'));
    let mut index = 0;
    while index < cells.len() {
        if !is_cyrillic(cells[index].char) {
            index += 1;
            continue;
        }
        let mut word = Word::new(is_ukrainian);
        while index < cells.len() && letter(cells[index].char) {
            let owner = cells[index].owner;
            let mut end = index + 1;
            while end < cells.len() && cells[end].owner == owner && letter(cells[end].char) {
                end += 1;
            }
            let part = &mut cells[index..end];
            part[0].out = word.read_part(part.iter().map(|cell| cell.char)).into();
            for cell in &mut part[1..] {
                cell.out = "".into();
            }
            index = end;
        }
    }
}
