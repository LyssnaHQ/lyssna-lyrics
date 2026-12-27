import type { Word } from "./types";

/** Concatenate the original pieces without inserting spaces or normalizing text. */
export function joinText(parts: readonly { text: string }[], start = 0, end = parts.length) {
  let text = "";
  for (let i = start; i < end; i++) text += parts[i].text ?? "";
  return text;
}

// Flatten lines kept with the song so they do not retain a chain of strings.
export function lineFromWords(words: readonly { text: string }[]) {
  return words.map(word => word.text).join("");
}

export function joinedWords(left: Word, right: Word) {
  return !/^\s/u.test(right.text) && !/\s$/u.test(left.text);
}

/** Preserve per-syllable timing while keeping split words in one layout box. */
export function wordGroups(words: Word[]): Word[][] {
  const groups: Word[][] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (i && joinedWords(words[i - 1], word)) groups[groups.length - 1].push(word);
    else groups.push([word]);
  }
  return groups;
}
