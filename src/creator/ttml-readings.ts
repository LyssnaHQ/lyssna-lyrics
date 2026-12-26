import { closestReading } from "./reading-alignment";
import type { Lyrics } from "./types";
import { isSectionLine, type CreatorLine } from "./ttml-creator-model";

/** Every word, timed or not, so the romanizer sees the whole song. */
export function romanizeRequest(lines: CreatorLine[], suppliedReadings = false): Lyrics {
  return {
    lines: lines.map((line) => {
      const words = line.units.map((unit, index) => ({
        start_ms: 0,
        end_ms: 0,
        text: index > 0 && !unit.joined ? ` ${unit.text}` : unit.text,
      }));
      return {
        start_ms: 0,
        end_ms: 0,
        text: words.map((word) => word.text).join(""),
        translation: "",
        romanization: suppliedReadings ? line.romanization ?? "" : "",
        words,
        background: line.background,
        opposite: line.opposite,
      };
    }),
    source: "TTML Creator",
    instrumental: false,
    synced: true,
  };
}

// Intern each lowercase letter once per import. A Unicode letter can
// lowercase to multiple code points, so keep the full string as its key.
function appendLetters(text: string, alphabet: Map<string, number>, letters: number[], at?: number[]) {
  let index = 0;
  for (const char of text) {
    if (/[\p{L}\p{N}]/u.test(char)) {
      const key = char.toLowerCase();
      let id = alphabet.get(key);
      if (id === undefined) alphabet.set(key, id = alphabet.size);
      letters.push(id);
      at?.push(index);
    }
    index++;
  }
}

/**
 * Swaps Lyssna's readings for the ones in a romanized copy of the lyrics
 * (Genius Romanizations), where a line of it matches. Each syllable takes
 * the stretch of that line its own reading lines up with; words that were
 * already in Latin letters stay as they are.
 */
export function readingsFrom(
  request: Lyrics,
  romanized: Lyrics,
  text: string,
): Lyrics {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !isSectionLine(line));
  const alphabet = new Map<string, number>();
  const candidates = [
    ...lines,
    ...lines.slice(1).map((line, index) => `${lines[index]} ${line}`),
  ].map(text => {
    const letters: number[] = [];
    const at: number[] = [];
    appendLetters(text, alphabet, letters, at);
    return { chars: Array.from(text), letters, at };
  });
  const out = romanized.lines.map((line, lineIndex) => {
    const asked = request.lines[lineIndex]?.words;
    const read = (index: number) =>
      line.words[index].text.trim() !== asked?.[index]?.text.trim();
    if (asked?.length !== line.words.length || !line.words.some((_, index) => read(index)))
      return line;
    const ours: number[] = [];
    const starts = line.words.map((word) => {
      const start = ours.length;
      appendLetters(word.text, alphabet, ours);
      return start;
    });
    if (ours.length < 2) return line;
    const best = closestReading(ours, candidates);
    if (!best) return line;
    const { theirs, at } = best;
    const words = line.words.map((word, index) => {
      if (!read(index)) return word;
      const from = at[starts[index]];
      const to = index + 1 < starts.length ? at[starts[index + 1]] : at[ours.length];
      if (from >= to) return word;
      // The line's edges take in the whole word they land in: Lyssna
      // reads 零 as "rei" where Genius writes "Zero".
      const edge = (at: number) => at >= 0 && !/[\s()]/.test(theirs.chars[at]);
      let begin = theirs.at[from];
      if (starts[index] === 0) while (edge(begin - 1)) begin--;
      let stop: number;
      if (index + 1 === starts.length || starts[index + 1] === ours.length) {
        stop = theirs.at[to - 1] + 1;
        while (stop < theirs.chars.length && edge(stop)) stop++;
      } else stop = theirs.at[to];
      const reading = theirs.chars
        .slice(begin, stop)
        .join("")
        .replace(/[()]/g, "")
        .trim();
      if (!reading) return word;
      return { ...word, text: /^\s/.test(word.text) ? ` ${reading}` : reading };
    });
    return { ...line, words, text: words.map((word) => word.text).join("") };
  });
  return { ...romanized, lines: out };
}

/** Fills empty readings and ones it filled before; hand-typed ones survive. */
export function applyRomanized(
  lines: CreatorLine[],
  request: Lyrics,
  romanized: Lyrics,
): CreatorLine[] {
  let changed = false;
  const next = lines.map((line, lineIndex) => {
    const words = romanized.lines[lineIndex]?.words;
    const asked = request.lines[lineIndex]?.words;
    if (
      words?.length !== line.units.length ||
      asked?.length !== line.units.length
    )
      return line;
    const units = line.units.map((unit, index) => {
      const reading = words[index].text.trim();
      const spaced = index > 0 && /^\s/.test(words[index].text);
      // A typed reading stays, but learns where its word starts.
      if (
        unit.roman &&
        !unit.romanAuto &&
        unit.romanSpaced === undefined &&
        asked[index].text.trim() === unit.text
      ) {
        changed = true;
        return { ...unit, romanSpaced: spaced };
      }
      if (
        (unit.roman && !unit.romanAuto) ||
        !reading ||
        reading === unit.text ||
        (reading === unit.roman && unit.romanSpaced === spaced) ||
        asked[index].text.trim() !== unit.text
      )
        return unit;
      changed = true;
      return {
        ...unit,
        roman: reading,
        romanAuto: true,
        romanSpaced: spaced,
        ...(reading !== unit.roman && { romanStarts: undefined }),
      };
    });
    return units.some((unit, index) => unit !== line.units[index])
      ? { ...line, units }
      : line;
  });
  return changed ? next : lines;
}
