import type { Line } from "./lyssna/types";
import { joinedWords, joinText } from "./lyssna/word-groups";
import { bracketRanges, OPEN_BRACKET_TEST, stripBracketCharacters } from "./lyric-brackets";
import { assignTransliteration, capitalizeFirstGeneratedWord, distributeRanges,
  type TimedSyllable, type TimedVocal, type TimedGroup } from "./vocal-timing";
import { cumulativeWeights, splitWords, type WordUnit } from "./word-segmentation";

// splitWords(text, false) splits on internal whitespace and hyphens.
// Leading and trailing separators alone cannot create a second unit.
const APPLE_SPLIT_TEST = /\S\s+\S|[^\s-]-+[^\s-]/;
const APPLE_REPAIR_TEST = new RegExp(OPEN_BRACKET_TEST.source + "|" + APPLE_SPLIT_TEST.source);

// Use the same groups as wordTimedInput. Only lead vocals are examined
// for brackets, but Apple Music can combine words in either voice.
function repairCandidates(lines: Line[], apple: boolean) {
  const lead = apple ? APPLE_REPAIR_TEST : OPEN_BRACKET_TEST;
  let candidates: Set<Line> | undefined;
  let previous: Line | undefined;
  for (const line of lines) {
    const backing = line.background && previous && line.opposite === previous.opposite;
    previous = line;
    if (backing && !apple) continue;
    const pattern = backing ? APPLE_SPLIT_TEST : lead;
    for (const word of line.words) {
      if (!pattern.test(word.text)) continue;
      (candidates ??= new Set()).add(line);
      break;
    }
  }
  return candidates;
}

function wordTimedInput(lines: Line[]) {
  const groups: TimedGroup[] = [];
  for (const line of lines) {
    const { words } = line;
    const syllables = new Array<TimedSyllable>(words.length);
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      syllables[i] = { text: word.text.trim(), start: word.start_ms / 1_000, end: word.end_ms / 1_000,
        isPartOfWord: i + 1 < words.length && joinedWords(word, words[i + 1]),
        romanization: word.romanization?.trim(), estimated: word.estimated, sung_by: word.sung_by };
    }
    const vocal: TimedVocal = { start: line.start_ms / 1_000, end: line.end_ms / 1_000, original: line, syllables };
    const last = groups[groups.length - 1];
    if (line.background && last && last.opposite === line.opposite) (last.background ??= []).push(vocal);
    else groups.push({ lead: vocal, opposite: line.opposite });
  }
  return groups;
}

// New backing phrases can need their own split after brackets are removed.
function needsRepair(vocal: TimedVocal, candidates: Set<Line>) {
  return !vocal.original || candidates.has(vocal.original);
}

function appendTimedWords(output: TimedSyllable[], units: WordUnit[], source: TimedSyllable) {
  const offset = output.length;
  const weights = cumulativeWeights(units);
  distributeRanges(units, source.start, source.end, (part, _, start, end) => {
    output.push({ text: part.text, start, end, isPartOfWord: part.isPartOfWord, sung_by: source.sung_by });
  }, weights);
  // Align just the words from this span. The slice shares the new words.
  if (source.romanization) assignTransliteration(output.slice(offset), source.romanization, weights);
}

function splitAppleSyllables(vocal: TimedVocal, candidates: Set<Line>) {
  if (!needsRepair(vocal, candidates)) return false;
  const { syllables } = vocal;
  let splitSyllables: TimedSyllable[] | null = null;

  for (let index = 0; index < syllables.length; index++) {
    const syllable = syllables[index];
    if (!APPLE_SPLIT_TEST.test(syllable.text)) {
      splitSyllables?.push(syllable);
      continue;
    }

    const parts = splitWords(syllable.text, false);
    splitSyllables ??= syllables.slice(0, index);
    appendTimedWords(splitSyllables, parts, syllable);
    // A span can end mid-word. Keep its boundary with the next span.
    splitSyllables[splitSyllables.length - 1].isPartOfWord = syllable.isPartOfWord;
  }

  if (splitSyllables) vocal.syllables = splitSyllables;
  return !!splitSyllables;
}

function separateBracketedSyllables(words: TimedSyllable[]) {
  if (!words.some(word => OPEN_BRACKET_TEST.test(word.text))) return null;
  const ranges = bracketRanges(joinText(words));
  if (!ranges.length) return null;

  const lead: TimedSyllable[] = [];
  const groups: TimedSyllable[][] = ranges.map(() => []);
  let offset = 0;
  let rangeIndex = 0;
  for (const word of words) {
    const end = offset + word.text.length;
    // Timed input is already trimmed. Most words are outside the ranges.
    if (rangeIndex === ranges.length || end <= ranges[rangeIndex].start) {
      if (word.text) lead.push(word);
      offset = end;
      continue;
    }
    let start = offset;
    while (start < end) {
      const range = ranges[rangeIndex];
      const background = Boolean(range && start >= range.start);
      const limit = Math.min(end, range ? (background ? range.end : range.start) : end);
      const original = word.text.slice(start - offset, limit - offset);
      const text = background ? stripBracketCharacters(original) : original.trim();
      if (text) {
        const destination = background ? groups[rangeIndex] : lead;
        // A partial span keeps its timestamps, but a reading only
        // belongs to a piece that still contains the full vocal text.
        const whole = start === offset && limit === end;
        destination.push({
          ...word, text,
          isPartOfWord: limit === end && word.isPartOfWord,
          romanization: word.romanization !== undefined && (whole || text === stripBracketCharacters(word.text))
            ? stripBracketCharacters(word.romanization) : undefined,
        });
      }
      if (range && limit === range.end) rangeIndex++;
      start = limit;
    }
    offset = end;
  }

  const background: TimedVocal[] = groups.filter(group => group.length > 0).map(group => {
    capitalizeFirstGeneratedWord(group);
    return { start: group[0].start, end: group.at(-1)!.end, syllables: group };
  });
  return background.length ? { lead, background } : null;
}

// The groups are fresh copies of the source timings. Edit those groups
// in place and keep each original line available for metadata and readings.
function extractBackground(groups: TimedGroup[], preserveStandalone: boolean, candidates: Set<Line>) {
  const output: TimedGroup[] = [];
  let pending: TimedVocal[] = [];
  let changed = false;
  for (const group of groups) {
    const separated = needsRepair(group.lead, candidates) ? separateBracketedSyllables(group.lead.syllables) : null;
    if (separated && (separated.lead.length || !preserveStandalone)) {
      changed = true;
      if (!separated.lead.length) {
        // A standalone backing phrase belongs to the next lead unless
        // the track ends first. Preserve every original timestamp.
        separated.background[0].original = group.lead.original;
        pending.push(...(group.background ?? []), ...separated.background);
        continue;
      }
      group.lead.syllables = separated.lead;
      group.background = group.background?.concat(separated.background) ?? separated.background;
    }
    if (pending.length) {
      group.background = pending.concat(group.background ?? []);
      pending = [];
    }
    output.push(group);
  }
  // A recording consisting only of backing phrases has no lead to attach to.
  if (!changed || !output.length) return;
  if (pending.length) {
    const last = output[output.length - 1];
    last.background = last.background?.concat(pending) ?? pending;
  }
  return output;
}

export function repairTimedLines(lines: Line[], apple: boolean) {
  const candidates = repairCandidates(lines, apple);
  if (!candidates) return;
  const groups = wordTimedInput(lines);
  const separated = extractBackground(groups, !apple, candidates);
  if (!apple) return separated;
  const result = separated ?? groups;
  let changed = !!separated;
  for (const group of result) {
    if (splitAppleSyllables(group.lead, candidates)) changed = true;
    if (!group.background) continue;
    for (const vocal of group.background) if (splitAppleSyllables(vocal, candidates)) changed = true;
  }
  return changed ? result : undefined;
}
