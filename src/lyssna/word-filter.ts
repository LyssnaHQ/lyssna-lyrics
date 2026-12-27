import type { Line, Lyrics } from "./types";
import { gibberishLine, gibberishSyllables } from "./gibberish";
import { subscribeCapitals } from "./capital-guide";
import { needsSentenceCase, sentenceCaseLine } from "./sentence-case";

/** Display styling leaves translations, readings and source lyrics alone. */
export type WordFilter = "off" | "sentence" | "gibberish" | "lower" | "upper";

export const WORD_FILTER_OPTIONS = [
  ["off", "Off"],
  ["sentence", "Sentence case"],
  ["gibberish", "Gibberish"],
  ["lower", "all lowercase"],
  ["upper", "ALL UPPERCASE"],
] as const satisfies readonly (readonly [WordFilter, string])[];

const filtered = {
  sentence: new WeakMap<Lyrics, Lyrics>(),
  gibberish: new WeakMap<Lyrics, Lyrics>(),
  lower: new WeakMap<Lyrics, Lyrics>(),
  upper: new WeakMap<Lyrics, Lyrics>(),
};

subscribeCapitals(() => { filtered.sentence = new WeakMap(); });

/** A line respelled as gibberish: timed words are respelled together so
 *  phrases join, and the line text follows them. */
function gibberish(line: Line): Line {
  if (!line.words.length) return { ...line, text: gibberishLine(line.text) };
  const texts = gibberishSyllables(line.words.map((word) => word.text));
  return {
    ...line,
    text: texts.join("").trim(),
    words: line.words.map((word, index) => ({ ...word, text: texts[index] })),
  };
}

function filteredLines(lines: Line[], filter: WordFilter) {
  if (filter !== "sentence" && filter !== "gibberish") {
    const change = (text: string) => filter === "lower" ? text.toLocaleLowerCase() : text.toLocaleUpperCase();
    return lines.map(line => ({
      ...line,
      text: change(line.text),
      words: line.words.map(word => ({ ...word, text: change(word.text) })),
    }));
  }

  const transform = filter === "sentence" ? sentenceCaseLine : gibberish;
  const seen = new Map<string, number>();
  const result = new Array<Line>(lines.length);
  for (let row = 0; row < lines.length; row++) {
    const line = lines[row];
    const index = seen.get(line.text);
    if (index !== undefined && sameSpellingInput(lines[index], line)) {
      // Repeated lines can share spelling, but keep their own syllable timings.
      const source = lines[index];
      const styled = result[index];
      const words = line.words.map((word, i) => source.words[i] === styled.words[i]
        ? word : { ...word, text: styled.words[i].text });
      const copy = { ...line, words, text: styled.text };
      if (filter === "sentence") copy.section = styled.section;
      result[row] = copy;
    } else {
      seen.set(line.text, row);
      result[row] = transform(line);
    }
  }
  return result;
}

function sameSpellingInput(a: Line, b: Line) {
  return a.section === b.section && a.words.length === b.words.length &&
    a.words.every((word, i) => word.text === b.words[i].text);
}

/** The lyrics with the filter applied. The same lyrics give the same
 *  object back, so animators keyed on them are not rebuilt each frame. */
export function filterWords<T extends Lyrics | null | undefined>(
  lyrics: T,
  filter: WordFilter = "off",
): T {
  if (!lyrics || filter === "off" || !(filter in filtered)) return lyrics;
  const cache = filtered[filter];
  let result = cache.get(lyrics);
  if (!result) {
    if (filter === "sentence" && !needsSentenceCase(lyrics.lines)) {
      cache.set(lyrics, lyrics);
      return lyrics;
    }
    result = { ...lyrics, lines: filteredLines(lyrics.lines, filter) };
    cache.set(lyrics, result);
  }
  return result as T;
}
