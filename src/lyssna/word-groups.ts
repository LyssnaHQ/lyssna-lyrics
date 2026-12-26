import type { Word } from "./types";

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
