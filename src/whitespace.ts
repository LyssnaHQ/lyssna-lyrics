/** Trim label or lyric text and separate words with one ordinary space. */
export function collapseWhitespace(value: string | null | undefined) {
  const text = value?.trim() ?? "";
  // Single spaces already separate most words. Only rewrite runs of
  // spaces or other whitespace, including line breaks and NBSP.
  return /[^\S ]| {2}/.test(text) ? text.replace(/\s+/g, " ") : text;
}
