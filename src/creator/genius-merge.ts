import { geniusBackgrounds, isSectionLine, sectionFrom, sectionName, textOf } from "./creator-text";
import { parseText } from "./draft-timings";
import { geniusGaps, type MissingLine } from "./genius-gaps";
import { reviewLyrics, reviewSections, type GeniusChanges, type GeniusKind } from "./genius-review";
import { alignGenius, bracketRuns, namedVerses, styledSource } from "./genius-source";
import { balanceStyles, plain, unmark } from "./genius-tokens";
import { capitalFirst, splitBrackets } from "./import-lyrics";
import { duetsFromSingers, lineVoice, sectionVoices } from "./section-voices";
import { singerList, type SongSection } from "./song-parts";
import type { CreatorLine } from "./ttml-creator-model";
import { alignWords } from "./word-alignment";
import { dropEndComma } from "./word-placement";

const words = (text: string) =>
  text.split(/[^\p{L}\p{N}']+/u).map(plain).filter(Boolean);
const lineWords = (line: CreatorLine) => words(textOf(line));

/**
 * Puts the sections named in `text` ("[Chorus]" lines, as Genius writes
 * them) on the matching lines of a synced draft. Words and timings stay
 * as they are. Genius often breaks lines elsewhere than the draft does, so
 * the two are lined up word by word, and each section starts at the draft
 * line nearest its first word.
 * Undefined when no section could be placed.
 */
export function applySections(
  lines: CreatorLine[],
  genius: string,
  includeSingers = true,
): CreatorLine[] | undefined {
  const text = namedVerses(genius);
  const ours: string[] = [];
  const leadOf: number[] = [];
  const firstWord: number[] = [];
  const leads: number[] = [];
  lines.forEach((line, index) => {
    if (line.background) return;
    leads.push(index);
    firstWord.push(ours.length);
    for (const word of lineWords(line)) {
      ours.push(word);
      leadOf.push(leads.length - 1);
    }
  });

  // Section headers lose their styling here; it says which voice is which.
  const source = styledSource(text);
  const unstyled = source.rows
    .map((raw) => (isSectionLine(unmark(raw)) ? unmark(raw) : raw))
    .join("\n");
  // Backing vocals don't line up with the draft's leads, unless they are
  // all a section has: Genius writes an intro of ad-libs as "(Giga)".
  const parsed = parseText(geniusBackgrounds(unstyled));
  const theirs: string[] = [];
  const lineStart: number[] = [];
  const sections: { section: SongSection; from: number; to: number }[] = [];
  let pending: SongSection | undefined;
  const leadWords = parsed.map(line => line.background ? undefined : lineWords(line));
  for (let start = 0; start < parsed.length;) {
    pending = sectionFrom(parsed[start]) ?? pending;
    // Check the section once, including lead words after an opening ad-lib.
    let hasLead = !!leadWords[start]?.length;
    let end = start + 1;
    while (end < parsed.length && !parsed[end].part) {
      hasLead ||= !!leadWords[end]?.length;
      end++;
    }
    for (let i = start; i < end; i++) {
      if (hasLead && parsed[i].background) continue;
      const found = leadWords[i] ?? lineWords(parsed[i]);
      if (!found.length) continue;
      if (pending) sections.push({ section: pending, from: theirs.length, to: 0 });
      pending = undefined;
      for (const _ of found) lineStart.push(theirs.length);
      theirs.push(...found);
      if (sections.length) sections[sections.length - 1].to = theirs.length;
    }
    start = end;
  }

  const pairs = alignWords(ours, theirs);
  const parts = new Map<number, SongSection>();
  for (const { section, from, to } of sections) {
    let j = from;
    while (j < to && pairs[j] < 0) j++;
    if (j === to) continue;
    // Step back over words of that Genius line the draft left out, then
    // round to the nearest line start.
    let before = j - 1;
    while (before >= 0 && pairs[before] < 0) before--;
    const word = Math.max(
      before < 0 ? 0 : pairs[before] + 1,
      pairs[j] - (j - lineStart[j]),
    );
    const lead = leadOf[word];
    const start = firstWord[lead];
    const end = firstWord[lead + 1] ?? ours.length;
    const at = word - start <= (end - start) / 2 ? lead : lead + 1;
    if (at < leads.length && !parts.has(leads[at]))
      parts.set(leads[at], section);
  }
  if (!parts.size) return;
  const tagged = lines.map((line, index) => {
    const { part: _, singer: __, ...rest } = line;
    const section = parts.get(index);
    return section ? { ...rest, ...(includeSingers ? section : { part: section.part }) } : rest;
  });
  return includeSingers ? geniusVoices(tagged, source, "sections") : tagged;
}

/** Keep authored boundaries. Multiple Genius parts can share one draft section. */
export function fillSectionSingers(lines: CreatorLine[], genius: string,
  artists: readonly { name: string }[], suggest: boolean, primaryShare: number) {
  const text = namedVerses(genius);
  const { tokensOf } = alignGenius(lines, styledSource(text));
  const merged = [...lines];
  const filled = new Set<number>();
  for (let start = 0; start < lines.length;) {
    let end = start + 1;
    while (end < lines.length && !lines[end].part) end++;
    if (!lines[start].part || lines[start].singer) {
      start = end;
      continue;
    }
    // Only count words matched inside this section. A missing Genius verse
    // must not inherit the singer of the previous one.
    const names = new Set<string>();
    for (let i = start; i < end; i++) {
      const line = lines[i];
      let lead = line.sungBy;
      const units = new Map<number, string>();
      for (const token of tokensOf[i]) {
        const word = token.match;
        if (!word?.voices.length) continue;
        for (const name of word.voices) names.add(name);
        const voice = word.voice ?? word.voices[0];
        lead ??= voice;
        for (const at of token.units) if (!units.has(at)) units.set(at, voice);
      }
      if (!units.size || line.sungBy) continue;
      merged[i] = {
        ...line,
        ...(lead !== names.values().next().value && { sungBy: lead }),
        units: line.units.map((unit, at) => {
          const voice = units.get(at);
          return voice && voice !== lead && !unit.sungBy ? { ...unit, sungBy: voice } : unit;
        }),
      };
    }
    if (names.size) {
      merged[start] = { ...merged[start], singer: singerList([...names]) };
      for (let i = start; i < end; i++) filled.add(i);
    }
    start = end;
  }
  if (!filled.size) return;
  const tagged = duetsFromSingers(merged, artists, suggest, primaryShare);
  const keepSides = lines.some(line => line.opposite);
  return lines.map((line, i) => !filled.has(i) ? line
    : keepSides ? { ...tagged[i], opposite: line.opposite } : tagged[i]);
}

/**
 * Lyrics fixes from Genius on a synced draft: what Genius brackets moves to
 * background lines, lines start with Genius's capitals, and commas left at a
 * line's end go. Sections, words and timings stay. Undefined when nothing
 * changed.
 */
export function applyGeniusLyrics(
  lines: CreatorLine[],
  genius: string,
): CreatorLine[] | undefined {
  const text = namedVerses(genius);
  const fixed = geniusVoices(lines, styledSource(text), "lyrics");
  // A backing split always adds a line. Otherwise this pass can only
  // capitalize the opening word or drop trailing commas and comma units.
  const changed = fixed.length !== lines.length || fixed.some(({ units }, i) => {
    const before = lines[i].units;
    return before !== units && (before.length !== units.length ||
      units.some((unit, j) => unit.text !== before[j].text));
  });
  return changed ? fixed : undefined;
}

// Genius translations have no timestamps. Only pair complete lines with a single destination.
export function fillGeniusTranslations(lines: CreatorLine[], original: string, english: string) {
  const verses = (text: string) => text.split(/\r?\n/).map(line => line.trim()).filter(line => line && !isSectionLine(line));
  const translated = verses(english);
  if (!translated.length || translated.length !== verses(original).length) return lines;
  const { tokensOf, lyrics } = alignGenius(lines, { rows: balanceStyles(original), headers: new Map() });
  return lines.map((line, index) => {
    const tokens = tokensOf[index];
    if (!tokens.length || line.translation?.trim()) return line;
    const source = tokens[0].match?.sourceLine;
    if (source === undefined || lyrics[source].size !== tokens.length ||
        !tokens.every(token => token.match?.sourceLine === source && token.match?.word === token.word)) return line;
    return { ...line, translation: translated[source] };
  });
}

/** Adds Genius lines the draft left out, untimed, where they go. */
export function addMissing(
  lines: CreatorLine[],
  missing: MissingLine[],
): CreatorLine[] {
  const groups = new Map<number, MissingLine[]>();
  for (const item of missing) {
    const group = groups.get(item.after);
    if (group) group.push(item);
    else groups.set(item.after, [item]);
  }

  const result: CreatorLine[] = [];
  let section = -1;
  let voices: string[] | undefined;
  // Items before the first line share its section and side.
  for (let index = -1; index < lines.length; index++) {
    const line = lines[Math.max(0, index)];
    if (line?.part) {
      section = Math.max(0, index);
      voices = undefined;
    }
    if (index >= 0 && line.units.length) result.push(line);
    const group = groups.get(index);
    if (!group) continue;
    voices ??= sectionVoices(lines, section);
    for (const { text, background, voice } of group) {
      const units = parseText(text.replace(/[()（）]/g, ""))[0]?.units;
      if (!units?.length) continue;
      result.push({
        units,
        background,
        opposite: line?.opposite ?? false,
        ...(voice && voice !== voices[0] && voices.includes(voice) && { sungBy: voice }),
      });
    }
  }
  return result;
}

/**
 * Whole lines the draft and Genius disagree on: background lines Genius
 * sings outside any bracket, and lead lines it has all in brackets. A
 * draft may set either apart on purpose, so they are only pointed out.
 */
function geniusDisputes(lines: CreatorLine[], { tokensOf }: ReturnType<typeof alignGenius>) {
  const first = lines.findIndex((line) => line.units.length);
  const leads: number[] = [];
  const echoes: number[] = [];
  lines.forEach((line, index) => {
    const tokens = tokensOf[index];
    let lead = 0, bracketed = 0;
    for (const { match } of tokens) {
      if (!match) continue;
      if (match.group === -1) lead++;
      else bracketed++;
    }
    if (line.background) {
      if (lead && lead * 2 >= tokens.length && !bracketed) leads.push(index);
    } else if (
      // A song's opening ad-libs are its lead.
      index !== first &&
      bracketed &&
      bracketed * 2 >= tokens.length &&
      !lead
    )
      echoes.push(index);
  });
  return { leads, echoes };
}

/**
 * Who sings and what's a backing vocal, from Genius's styling: italic and
 * bold say who sings, so a line takes the voice of its first word and
 * words another voice sings keep theirs; what Genius brackets moves to a
 * background line, even where the draft sings it in the lead line.
 */
function geniusVoices(
  placed: CreatorLine[],
  source: ReturnType<typeof styledSource>,
  kind: GeniusKind,
): CreatorLine[] {
  const { tokensOf, groupSize } = alignGenius(placed, source);
  const sections = kind === "sections";

  const tagged = sections ? [...placed] : placed;
  if (sections) {
    // Placing sections skips Genius's bracketed words, so a section whose
    // first lines the draft sings from them ("Waking something ancient")
    // started late. It moves back over lead lines Genius has in it.
    const sectionOfLine = tokensOf.map(
      (tokens) =>
        tokens.find(token => token.match)?.match?.section,
    );
    tagged.forEach((line, index) => {
      const at = sectionOfLine[index];
      if (!line.part || at === undefined) return;
      let start = index;
      for (let before = index - 1; before >= 0; before--) {
        if (tagged[before].part) break;
        if (tagged[before].background) continue;
        if (sectionOfLine[before] !== at) break;
        start = before;
      }
      if (start === index) return;
      const { part, singer, ...rest } = line;
      tagged[index] = rest;
      tagged[start] = {
        ...tagged[start],
        part,
        ...(singer !== undefined && { singer }),
      };
    });
  }

  let voices: string[] = [];
  const voicedLines = tagged.map((unpunctuated, index) => {
    if (!sections) {
      // Genius ends a line where a draft split it after a comma ("廻れ、").
      const original = {
        ...unpunctuated,
        units: dropEndComma(unpunctuated.units),
      };
      // A lead line Genius starts with a capital starts with one here too.
      const opening = tokensOf[index][0];
      return !original.background &&
        opening?.units[0] === 0 &&
        opening.match?.capital
        ? {
            ...original,
            units: [capitalFirst(original.units[0]), ...original.units.slice(1)],
          }
        : original;
    }
    const line = unpunctuated;
    if (line.part) voices = sectionVoices(tagged, index);
    if (voices.length < 2) return line;
    let lineVoice: string | undefined;
    const unitVoices = new Map<number, string>();
    for (const token of tokensOf[index]) {
      const voice = token.match?.voice;
      if (!voice || !voices.includes(voice)) continue;
      lineVoice ??= voice;
      for (const unit of token.units)
        if (!unitVoices.has(unit)) unitVoices.set(unit, voice);
    }
    if (!lineVoice) return line;
    const { sungBy: _, ...rest } = line;
    return {
      ...rest,
      ...(lineVoice !== voices[0] && { sungBy: lineVoice }),
      units: line.units.map((unit, at) => {
        const voice = unitVoices.get(at);
        if (!voice) return unit;
        const { sungBy: __, ...bare } = unit;
        return voice === lineVoice ? bare : { ...bare, sungBy: voice };
      }),
    };
  });

  if (sections || !groupSize.size) return voicedLines;
  return voicedLines.flatMap((line, index) => {
    if (line.part) voices = sectionVoices(voicedLines, index);
    const runs = bracketRuns(line, tokensOf[index], groupSize);
    if (!runs.length) return line;
    // A background line Genius brackets only part of holds a lead too
    // ("この刻が say my name"): the rest goes back to the lead, when
    // several of its words are ones Genius sings outside brackets.
    const inRun = (unit: number) =>
      runs.some(([from, to]) => unit >= from && unit < to);
    if (line.background) {
      const lead = tokensOf[index].filter(
        (token) => !token.units.some(inRun),
      );
      const sung = lead.filter((token) => token.match?.group === -1);
      if (sung.length < 2 || sung.length * 2 < lead.length) return line;
    }
    const units = [...line.units];
    for (const [from, to] of runs) {
      units[from] = {
        ...units[from],
        joined: false,
        text: `(${units[from].text.replace(/^[(（]/, "")}`,
      };
      // A comma after the bracket ("ancient), oh") belongs to the lead.
      const [, word, comma] = units[to - 1].text.match(
        /^(.*?)[)）]?([,，、;]*)$/su,
      )!;
      units[to - 1] = { ...units[to - 1], text: `${word})` };
      const before = units[from - 1];
      if (
        comma &&
        before &&
        !inRun(from - 1) &&
        to < units.length &&
        !/[,，、;.!?。！？…]$/u.test(before.text)
      )
        units[from - 1] = { ...before, text: before.text + comma };
      if (units[to]) units[to] = { ...units[to], joined: false };
    }
    // A draft line that is all one Genius bracket was set apart as a line
    // on purpose, often a voice sung over the lead, so it stays a lead.
    const split = splitBrackets(
      { ...line, units, background: false },
      true,
    );
    if (split.length === 1 && !split[0].background) return line;
    const own = line.sungBy ?? voices[0];
    return split.map((part) => {
      const units = dropEndComma(part.units);
      if (voices.length < 2) return { ...part, units };
      const sung = units.map((unit) => unit.sungBy ?? own);
      const { sungBy: _, ...rest } = part;
      return {
        ...rest,
        ...(sung[0] !== voices[0] && { sungBy: sung[0] }),
        units: units.map((unit, at) => {
          const { sungBy: __, ...bare } = unit;
          return sung[at] === sung[0] ? bare : { ...bare, sungBy: sung[at] };
        }),
      };
    });
  });
}

/** What Sections or Lyrics fixes from Genius changed, for a look before
 *  keeping it. */
export function geniusChanges(
  before: CreatorLine[],
  after: CreatorLine[],
  genius?: string,
  kind: GeniusKind = "sections",
): GeniusChanges {
  const lyrics = kind === "lyrics";
  const source = lyrics && genius ? namedVerses(genius) : undefined;
  const alignment = source ? alignGenius(after, styledSource(source)) : undefined;
  const { leads, echoes: bracketed } =
    alignment
      ? geniusDisputes(after, alignment)
      : { leads: [], echoes: [] };
  const changes: GeniusChanges = {
    kind,
    sections: [],
    backgrounds: [],
    singers: [],
    mixed: [],
    leads: leads.map((line) => ({ line, text: textOf(after[line]) })),
    echoes: bracketed.map((line) => ({ line, text: textOf(after[line]) })),
    ...(alignment
      ? geniusGaps(after, alignment)
      : { missing: [], differs: [] }),
    commas: [],
    earlier: [],
  };
  if (lyrics) reviewLyrics(before, after, changes);
  else reviewSections(before, after, changes);
  return changes;
}

/** "[...]" lines that name no Genius section, so add no tag. */
export function unknownSections(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) => isSectionLine(line) && line !== "[]" && !sectionName(line),
    );
}

export function linesFromGenius(styled: string, artists: readonly { name: string }[], suggest: boolean, primaryShare: number): CreatorLine[] {
  const parsed = parseText(geniusBackgrounds(unmark(namedVerses(styled))));
  return duetsFromSingers(applySections(parsed, styled) ?? parsed, artists, suggest, primaryShare);
}
