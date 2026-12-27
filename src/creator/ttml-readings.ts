import { lineFromWords } from "../lyssna/word-groups";
import { closestReading } from "./reading-alignment";
import type { Lyrics, Word } from "./types";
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
        text: lineFromWords(words),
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
const letter = /[\p{L}\p{N}]/u;
function appendLetters(text: string, alphabet: Map<string, number>, letters: number[]) {
  for (const char of text) {
    if (letter.test(char)) {
      const key = char.toLowerCase();
      let id = alphabet.get(key);
      if (id === undefined) alphabet.set(key, id = alphabet.size);
      letters.push(id);
    }
  }
}

function createReadingMatcher(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !isSectionLine(line));
  const alphabet = new Map<string, number>();
  const unique = new Map<string, number[]>();
  const singles = lines.map(text => {
    const existing = unique.get(text);
    if (existing) return existing;
    const letters: number[] = [];
    appendLetters(text, alphabet, letters);
    unique.set(text, letters);
    return letters;
  });
  // Preserve the original priority of all single lines before adjacent pairs.
  for (let i = 1; i < lines.length; i++) {
    const text = lines[i - 1] + " " + lines[i];
    if (!unique.has(text)) unique.set(text, singles[i - 1].concat(singles[i]));
  }
  const candidates = Array.from(unique, ([text, letters]) => ({ text, letters }));
  // Repeated lines can split the same letters into different timed words.
  // Share only their alignment and apply each line's own word boundaries.
  function match(ours: number[]) {
    const best = closestReading(ours, candidates);
    if (!best) return;
    const chars = Array.from(best.theirs.text);
    const positions: number[] = [];
    chars.forEach((char, index) => { if (letter.test(char)) positions.push(index); });
    return { chars, positions, bounds: best.at };
  }
  const matches = new Map<string, ReturnType<typeof match>>();
  return (words: Word[]) => {
    const ours: number[] = [];
    const starts = words.map((word) => {
      const start = ours.length;
      appendLetters(word.text, alphabet, ours);
      return start;
    });
    if (ours.length < 2) return;
    starts.push(ours.length);
    const key = ours.join(",");
    if (!matches.has(key)) matches.set(key, match(ours));
    const best = matches.get(key);
    if (best) return { ...best, starts };
  };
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
  const match = createReadingMatcher(text);
  const out = romanized.lines.map((line, lineIndex) => {
    const asked = request.lines[lineIndex]?.words;
    const read = (index: number) =>
      line.words[index].text.trim() !== asked?.[index]?.text.trim();
    if (asked?.length !== line.words.length || !line.words.some((_, index) => read(index)))
      return line;
    const best = match(line.words);
    if (!best) return line;
    const { starts, chars, positions, bounds } = best;
    const words = line.words.map((word, index) => {
      if (!read(index)) return word;
      const from = bounds[starts[index]];
      const to = bounds[starts[index + 1]];
      if (from >= to) return word;
      // At the edges, keep the whole word even when only part of it matched.
      const edge = (at: number) => at >= 0 && !/[\s()]/.test(chars[at]);
      let begin = positions[from];
      if (starts[index] === 0) while (edge(begin - 1)) begin--;
      let stop: number;
      if (starts[index + 1] === bounds.length - 1) {
        stop = positions[to - 1] + 1;
        while (stop < chars.length && edge(stop)) stop++;
      } else stop = positions[to];
      const reading = chars
        .slice(begin, stop)
        .join("")
        .replace(/[()]/g, "")
        .trim();
      if (!reading) return word;
      return { ...word, text: /^\s/.test(word.text) ? ` ${reading}` : reading };
    });
    return { ...line, words, text: lineFromWords(words) };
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
