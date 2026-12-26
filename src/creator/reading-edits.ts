import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";

/** Code point offsets of syllable breaks in a romanized reading. */
export function romajiSyllables(reading: string): number[] {
  const chars = Array.from(reading.toLowerCase());
  const vowel = (char?: string) => !!char && "aeiouāēīōū".includes(char);
  const letter = (char?: string) => !!char && /\p{L}/u.test(char);
  const cuts: number[] = [];
  for (let at = 1; at < chars.length; at++) {
    const before = chars[at - 1];
    const here = chars[at];
    const after = chars[at + 1];
    if (!letter(here) || !letter(before) || vowel(here)) continue;
    // A closing n stays with its syllable.
    const closingN = here === "n" && !vowel(after) && after !== "y";
    // A doubled consonant splits between its two letters.
    const doubled = here === after;
    if (
      (vowel(before) && !closingN && !doubled) ||
      (here === before && here !== "n")
    )
      cuts.push(at);
    else if (before === "n" && !vowel(here) && here !== "y") cuts.push(at);
  }
  return cuts;
}

function uncut(roman: string) {
  return roman.includes("|") ? roman.replaceAll("|", "") : roman;
}

/** Other words with this reading, however it is split. */
export function sameReadings(lines: CreatorLine[], at: Cursor): number {
  const bare = uncut(lines[at.line]?.units[at.unit]?.roman ?? "").toLowerCase();
  if (!bare) return 0;
  let matches = 0;
  for (const line of lines) {
    for (const unit of line.units) {
      if (unit.roman && uncut(unit.roman).toLowerCase() === bare) matches++;
    }
  }
  return matches - 1; // Exclude the selected occurrence.
}

/** Apply the same cuts to every matching reading, keeping its original case. */
export function splitReadings(lines: CreatorLine[], reading: string): CreatorLine[] {
  const bare = uncut(reading).toLowerCase();
  if (!bare) return lines;
  const cuts = new Set<number>();
  let letters = 0;
  for (const char of reading) {
    if (char === "|") cuts.add(letters);
    else letters++;
  }
  return lines.map(line => {
    let units: CreatorUnit[] | undefined;
    for (let i = 0; i < line.units.length; i++) {
      const unit = line.units[i];
      if (!unit.roman) continue;
      const text = uncut(unit.roman);
      if (text.toLowerCase() !== bare) continue;
      units ??= line.units.slice();
      let roman = "";
      let index = 0;
      for (const char of text) {
        if (cuts.has(index++)) roman += "|";
        roman += char;
      }
      if (roman !== unit.roman) {
        units[i] = {
          ...unit,
          roman,
          romanAuto: undefined,
          // Only separators changed, so equal lengths mean equal piece counts.
          romanStarts: roman.length === unit.roman.length ? unit.romanStarts : undefined,
        };
      }
    }
    return units ? { ...line, units } : line;
  });
}

export function setUnitRoman(lines: CreatorLine[], at: Cursor, value: string): CreatorLine[] {
  const line = lines[at.line];
  const unit = line?.units[at.unit];
  const roman = value.trim() || undefined;
  if (!unit || unit.roman === roman) return lines;
  const units = line.units.slice();
  units[at.unit] = {
    ...unit,
    roman,
    romanAuto: roman ? undefined : false,
    romanStarts: unit.romanStarts && roman?.split("|").length === unit.roman?.split("|").length
      ? unit.romanStarts : undefined,
  };
  const next = lines.slice();
  next[at.line] = { ...line, units };
  return next;
}
