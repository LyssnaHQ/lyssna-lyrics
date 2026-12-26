import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { repeatedPieces, symbolPieces } from "./ttml-syllables";

/** "eigh-" runs straight on into the next word, with no space. */
export const runsOn = (text: string) => /[\p{L}\p{N}’']-$/u.test(text);

export function textOf(line: CreatorLine) {
  let text = "";
  for (let i = 0; i < line.units.length; i++) {
    const unit = line.units[i];
    if (i && !unit.joined) text += " ";
    text += unit.text;
  }
  return text;
}

export function textUnits(body: string, editing: boolean) {
  const units: CreatorUnit[] = [];
  for (const word of body.split(/\s+/)) {
    const start = units.length;
    let joined = !editing && start > 0 && runsOn(units[start - 1].text);
    for (const part of word.includes("|") ? word.split("|") : [word]) {
      if (!part) continue;
      // Editing keeps existing timing boundaries, even when a span
      // contains several characters that normally split apart.
      if (editing) {
        units.push({ text: part, joined });
        joined = true;
        continue;
      }
      for (const piece of symbolPieces(part)) {
        for (const text of repeatedPieces(piece)) {
          units.push({ text, joined });
          joined = true;
        }
      }
    }
  }
  return units;
}
