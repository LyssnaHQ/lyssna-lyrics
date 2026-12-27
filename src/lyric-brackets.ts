import { collapseWhitespace } from "./whitespace";

const BRACKET_CHARACTER_REGEX = /[\[\](){}\uFF08\uFF09【】]/g;
export const OPEN_BRACKET_TEST = /[([\{\uFF08【]/;
const BRACKET_PAIRS: Readonly<Record<string, string>> = {
  "(": ")", "[": "]", "{": "}", "（": "）", "【": "】",
};

export function stripBracketCharacters(text: string | undefined): string {
  return collapseWhitespace(text?.replace(BRACKET_CHARACTER_REGEX, " "));
}

export function bracketRanges(text: string, multilineOnly = false): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  const pending: string[] = [];
  let start = 0;
  // Scan only delimiters. The final failed exec resets the global cursor.
  for (let match; (match = BRACKET_CHARACTER_REGEX.exec(text));) {
    const char = match[0];
    const close = BRACKET_PAIRS[char];
    if (close) {
      if (!pending.length) start = match.index;
      pending.push(close);
    } else if (pending.at(-1) === char) {
      pending.pop();
      const end = BRACKET_CHARACTER_REGEX.lastIndex;
      if (pending.length || end <= start + 2) continue;
      const body = text.slice(start + 1, end - 1);
      if (multilineOnly && !body.includes("\n")) continue;
      if (/[^\s[\](){}\uFF08\uFF09【】]/.test(body)) ranges.push({ start, end });
    }
  }
  return ranges;
}
