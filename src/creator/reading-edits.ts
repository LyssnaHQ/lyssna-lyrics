import type { CreatorLine, CreatorUnit, Cursor } from "./ttml-creator-model";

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
