import { collapseWhitespace } from "../whitespace";
import { hasOppositePrefix, isSectionLine, OPPOSITE_PREFIX, sectionOf } from "./creator-text";
import { balanceStyles, headerStyles, styleVoice, tokenize, unmark, type GeniusWord, type Token } from "./genius-tokens";
import { voicesOf } from "./song-parts";
import type { CreatorLine } from "./ttml-creator-model";
import { alignWords } from "./word-alignment";

/** Move Genius backing vocals to separate lines after their lead. */
export function geniusBackgrounds(text: string): string {
  if (!text.includes("(")) return text.replaceAll("\r\n", "\n");
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const opening = raw.indexOf("(");
    if (opening < 0) {
      lines.push(raw);
      continue;
    }
    // Slice only at outer parentheses so nested groups keep their punctuation.
    const groups: string[] = [];
    let main = "";
    let depth = 0;
    let from = 0;
    for (let i = opening; i < raw.length; i++) {
      if (raw[i] === "(") {
        if (depth++ > 0) continue;
        main += raw.slice(from, i) + " ";
        from = i + 1;
      } else if (raw[i] === ")" && depth && --depth === 0) {
        groups.push(raw.slice(from, i));
        from = i + 1;
      }
    }
    if (depth) {
      lines.push(raw);
      continue;
    }
    const prefix = hasOppositePrefix(raw.trimStart()) ? OPPOSITE_PREFIX + " " : "";
    main = collapseWhitespace(main + raw.slice(from)).replace(/ (?=[,.!?])/g, "");
    if (prefix) main = main.slice(OPPOSITE_PREFIX.length).trimStart();
    if (main) lines.push(prefix + main);
    for (const group of groups) {
      for (const part of group.split(";")) {
        const trimmed = part.trim();
        if (trimmed) lines.push(prefix + "(" + trimmed + ")");
      }
    }
  }
  return lines.join("\n");
}

/**
 * Rap battles and cyphers head each verse on Genius with only who raps it,
 * "[Dan Bull]"; those read as "[Verse: Dan Bull]". Typed lyrics keep such
 * lines as unknown headers instead.
 */
export function namedVerses(text: string) {
  return text.replace(
    /^([\uE000-\uE003]*)\[([^\]\n]+)\]([\uE000-\uE003]*)[ \t]*$/gm,
    (line, open: string, header: string, close: string) => {
      const name = collapseWhitespace(unmark(header));
      const section = sectionOf(`[${name}]`);
      if (!section && (!/\p{L}/u.test(name) || /[:?]/.test(name))) return line;
      const result = section ? line : `${open}[Verse: ${header.trim()}]${close}`;
      const last = (section?.singer ?? (section ? "" : name)).split(",").at(-1)?.trim();
      if (!last?.includes("&")) return result;
      // Genius can explicitly style the entire final pair as one vocal.
      const styled = headerStyles(header, [last]);
      return styled.italic || styled.bold ? result.replace("]", ",]") : result;
    },
  );
}

/**
 * The draft words that sit in one of Genius's bracketed runs, as
 * [from, to) unit ranges. A run counts when it holds at least half of
 * that bracket's words, so a stray match doesn't pull a word out.
 */
export function bracketRuns(
  line: CreatorLine,
  tokens: Token[],
  groupSize: Map<number, number>,
): [number, number][] {
  if (!tokens.some(token => token.match && token.match.group >= 0)) return [];
  const status: (number | undefined)[] = new Array(line.units.length);
  const lettered: number[] = [];
  for (const token of tokens) {
    const found = token.match;
    for (const unit of token.units) {
      if (lettered[lettered.length - 1] !== unit) lettered.push(unit);
      if (found && status[unit] === undefined) status[unit] = found.group;
    }
  }
  // A word spelled differently than on Genius goes with the words around
  // it when they agree.
  for (let at = 0; at < lettered.length; at++) {
    if (status[lettered[at]] !== undefined) continue;
    let end = at;
    while (end < lettered.length && status[lettered[end]] === undefined) end++;
    const before = at > 0 ? status[lettered[at - 1]] : undefined;
    const after = end < lettered.length ? status[lettered[end]] : undefined;
    const fill = before !== undefined && before === after ? before : -1;
    for (let gap = at; gap < end; gap++) status[lettered[gap]] = fill;
    at = end - 1;
  }
  // Punctuation goes with the word before it.
  for (let unit = 0; unit < status.length; unit++)
    status[unit] ??= status[unit - 1] ?? status[unit + 1] ?? -1;

  // Both tokens and their unit indices follow draft order. A token
  // straddling a boundary cannot count towards either run.
  const runs: [number, number][] = [];
  let cursor = 0;
  for (let from = 0; from < status.length; ) {
    const group = status[from]!;
    let to = from + 1;
    while (to < status.length && status[to] === group) to++;
    if (group >= 0) {
      const size = groupSize.get(group) ?? 1;
      let hits = 0;
      while (cursor < tokens.length && tokens[cursor].units[0] < to) {
        const token = tokens[cursor++];
        if (token.match?.group !== group || token.units[0] < from || token.units.at(-1)! >= to) continue;
        if (++hits * 2 >= size) {
          runs.push([from, to]);
          break;
        }
      }
    }
    from = to;
  }
  return runs;
}

/** The voices each styled section header sets in italic and in bold. */
export function styledSource(text: string) {
  const rows = balanceStyles(text);
  const headers = new Map<string, ReturnType<typeof headerStyles>>();
  for (const raw of rows) {
    const bare = unmark(raw);
    if (!isSectionLine(bare)) continue;
    const singer = sectionOf(bare)?.singer;
    if (singer && !headers.has(singer))
      headers.set(singer, headerStyles(raw, voicesOf(singer)));
  }
  return { rows, headers };
}

/** The draft's words lined up with Genius's, every one, brackets too. */
export function alignGenius(
  lines: CreatorLine[],
  { rows, headers }: ReturnType<typeof styledSource>,
) {
  const theirs: GeniusWord[] = [];
  const groupSize = new Map<number, number>();
  const count = { groups: 0 };
  const lyrics: { raw: string; size: number }[] = [];
  let section = 0;
  let voices: string[] = [];
  let styled: ReturnType<typeof headerStyles> | undefined;
  for (const raw of rows) {
    const bare = unmark(raw).trim();
    if (!bare) continue;
    if (isSectionLine(bare)) {
      const who = sectionOf(bare)?.singer ?? "";
      voices = voicesOf(who);
      styled = headers.get(who);
      section++;
      continue;
    }
    const tokens = tokenize(raw, count);
    const sourceLine = lyrics.length;
    lyrics.push({ raw, size: tokens.length });
    for (const [at, token] of tokens.entries()) {
      theirs.push({
        sourceLine,
        draftLine: undefined,
        word: token.word,
        voices,
        voice: styleVoice(token.style, voices, styled),
        group: token.group,
        capital: at === 0 && /^\p{Lu}/u.test(token.text),
        section,
      });
      if (token.group >= 0)
        groupSize.set(token.group, (groupSize.get(token.group) ?? 0) + 1);
    }
  }
  const ours: string[] = [];
  const tokensOf = lines.map(line => {
    const tokens = tokenize(line);
    for (const token of tokens) ours.push(token.word);
    return tokens;
  });
  const pairs = alignWords(ours, theirs.map(word => word.word));
  // Matches visit draft words in order. Keep both directions directly
  // on the alignment's own tokens, leaving the timed draft untouched.
  let line = 0, start = 0;
  for (let j = 0; j < pairs.length; j++) {
    const i = pairs[j];
    if (i < 0) continue;
    while (i >= start + tokensOf[line].length) start += tokensOf[line++].length;
    theirs[j].draftLine = line;
    tokensOf[line][i - start].match = theirs[j];
  }
  return { tokensOf, groupSize, theirs, lyrics };
}

export type GeniusAlignment = ReturnType<typeof alignGenius>;
