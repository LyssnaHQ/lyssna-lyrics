import { selectedUnitsByLine } from "./creator-selection";
import { plain } from "./genius-tokens";
import singerNames from "./singer-names.json";
import { artistNames, singerList, voicesOf } from "./song-parts";
import type { CreatorLine, Cursor } from "./ttml-creator-model";

/** The voices the section around a line names; empty when it names fewer than two. */
export function sectionVoices(lines: readonly Pick<CreatorLine, "part" | "singer">[], index: number): string[] {
  for (let at = index; at >= 0; at--) {
    const line = lines[at];
    if (line?.part) {
      const voices = line.singer ? voicesOf(line.singer) : [];
      return voices.length > 1 ? voices : [];
    }
  }
  return [];
}

const singerKey = (name: string) => plain(name.normalize("NFKD").replace(/\p{M}/gu, ""));
// Nicknames that can't be recovered from spelling alone. Only match credited artists.
const singerAliases = new Map(Object.entries(singerNames.aliases));

type Voice = { name: string; rank: number };

// The caller reads the lead voice from the sorted list.
function orderedNames(voices: Voice[], suggest: boolean) {
  if (suggest && voices.length > 1) voices.sort((a, b) => a.rank - b.rank);
  return [...new Set(voices.map(voice => voice.name))];
}

// Most section labels already use the credited spelling. Build the index
// for fragments only if an exact, normalized or alias match falls through.
function resolveVoices(artists: readonly { name: string }[], suggest: boolean) {
  const credits = artists.map(({ name }, rank) => ({
    name, rank, lower: name.toLowerCase(), key: singerKey(name),
  }));
  let parts: string[][] | undefined;
  const match = (name: string) => {
    const key = singerKey(name);
    if (!key) return;
    const lower = name.toLowerCase();
    const exact = credits.find(artist => artist.lower === lower);
    if (exact) return exact;
    let found: Voice | undefined;
    for (const artist of credits) {
      if (artist.key !== key) continue;
      if (found) return;
      found = artist;
    }
    if (found) return found;
    const alias = singerAliases.get(key);
    if (alias) {
      const credited = credits.find(artist => artist.key === alias);
      if (credited) return credited;
    }
    // Only unique, whole fragments can identify a credited artist.
    if (key.length < 3 || singerNames.ignoredFragments.includes(key)) return;
    parts ??= credits.map(artist => artist.name.split(/[^\p{L}\p{N}]+/u).map(singerKey));
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i].includes(key)) continue;
      if (found) return;
      found = credits[i];
    }
    return found;
  };

  const resolved = new Map<string, Voice>();
  return (raw: string) => {
    const cached = resolved.get(raw);
    if (cached) return cached;
    const members = artistNames(raw).map(name => match(name) ?? { name, rank: Infinity });
    let voice: Voice = members[0];
    if (members.length !== 1) {
      const names = orderedNames(members, suggest);
      voice = { name: names.join(" & ") || raw, rank: members[0]?.rank ?? Infinity };
    }
    resolved.set(raw, voice);
    return voice;
  };
}

export function duetsFromSingers(
  lines: CreatorLine[],
  artists: readonly { name: string }[],
  suggest: boolean,
  primaryShare: number,
): CreatorLine[] {
  if (!artists.length) return lines;
  const resolve = resolveVoices(artists, suggest);

  // Repeated sections commonly name the same singers in the same order.
  type Section = { original?: Voice; lead?: Voice; singer: string };
  const sections = new Map<string, Section>();
  let section: Section | undefined;

  const leads: { index: number; name: string; primary: boolean; opposite: boolean }[] = [];
  const tagged = lines.map((line, index) => {
    let singer = line.singer;
    if (line.part) {
      section = singer ? sections.get(singer) : undefined;
      if (singer && !section) {
        const voices = voicesOf(singer).map(resolve);
        const original = voices[0];
        const names = orderedNames(voices, suggest);
        section = { original, lead: voices[0], singer: names.length ? singerList(names) : singer };
        sections.set(singer, section);
      }
      singer = section?.singer ?? singer;
    }
    // Genius styling refers to the original order. Keep implicit vocals attached
    // to their singer even if Spotify orders the voices differently.
    const voice = line.sungBy ? resolve(line.sungBy) : section?.original;
    const sungBy = !line.sungBy && voice?.name === section?.lead?.name ? undefined : voice?.name;
    if (suggest && voice && !line.background && line.units.length) {
      leads.push({ index, name: voice.name.toLowerCase(), primary: voice.rank === 0, opposite: false });
    }
    const units = line.units.some(unit => unit.sungBy) ? line.units.map(unit => {
      if (!unit.sungBy) return unit;
      const name = resolve(unit.sungBy).name;
      return name === unit.sungBy ? unit : { ...unit, sungBy: name };
    }) : line.units;
    return singer === line.singer && sungBy === line.sungBy && units === line.units
      ? line : { ...line, singer, sungBy, units };
  });
  if (!leads.length) return tagged;

  // Count named lead lines only. When the first credit has a small part,
  // anchor the most frequent singer instead. Ties follow first appearance.
  const primaryLines = leads.filter(lead => lead.primary).length;
  if (primaryLines * 100 < primaryShare * leads.length) {
    const counts = new Map<string, number>();
    for (const { name } of leads) counts.set(name, (counts.get(name) ?? 0) + 1);
    let main = leads[0].name;
    for (const [name, count] of counts) if (count > counts.get(main)!) main = name;
    for (const lead of leads) lead.primary = lead.name === main;
  }
  // Work outward from the main singer so guest intros alternate into it.
  const anchor = Math.max(0, leads.findIndex(lead => lead.primary));
  for (const step of [-1, 1]) {
    for (let i = anchor + step; i >= 0 && i < leads.length; i += step) {
      const previous = leads[i - step];
      const current = leads[i];
      current.opposite = !current.primary &&
        (current.name === previous.name ? previous.opposite : !previous.opposite);
    }
  }
  for (const { index, opposite } of leads) {
    if (tagged[index].opposite !== opposite) tagged[index] = { ...tagged[index], opposite };
  }

  // Match the preview's lead/background pairing without changing who sings each part.
  let side = tagged.find(line => !line.background && line.units.length)?.opposite ?? false;
  return tagged.map(line => {
    if (!line.background && line.units.length) side = line.opposite;
    return line.background && line.opposite !== side ? { ...line, opposite: side } : line;
  });
}

/** Which voice sings a line, by its place in the section's list (0 is the first). */
export function lineVoice(voices: string[], line: CreatorLine) {
  return voices.length ? Math.max(0, voices.indexOf(line.sungBy ?? "")) : -1;
}

// Read a section's voices once, on its first selected line.
function applyVoice(
  lines: CreatorLine[],
  chosen: Set<number> | Map<number, Set<number>>,
  voice: string,
  edit: (line: CreatorLine, index: number, first: string) => CreatorLine,
) {
  let voices: string[] | undefined;
  return lines.map((line, index) => {
    if (line.part) voices = undefined;
    if (!chosen.has(index)) return line;
    voices ??= sectionVoices(lines, index);
    return voices.includes(voice) ? edit(line, index, voices[0]) : line;
  });
}

/** Sets who sings each of these lines; the first voice clears it. */
export function setLineVoice(
  lines: CreatorLine[],
  indexes: Iterable<number>,
  voice: string,
): CreatorLine[] {
  return applyVoice(lines, new Set(indexes), voice, (line, _, first) => {
    const { sungBy, ...rest } = line;
    return voice === first ? rest : { ...rest, sungBy: voice };
  });
}

/** Sets who sings these words; their line's own voice clears it. */
export function setUnitVoice(
  lines: CreatorLine[],
  cursors: Cursor[],
  voice: string,
): CreatorLine[] {
  const chosen = selectedUnitsByLine(cursors);
  return applyVoice(lines, chosen, voice, (line, index, first) => {
    const here = chosen.get(index)!;
    const lineVoice = line.sungBy ?? first;
    return {
      ...line,
      units: line.units.map((unit, at) => {
        if (!here.has(at)) return unit;
        const { sungBy: _, ...rest } = unit;
        return voice === lineVoice ? rest : { ...rest, sungBy: voice };
      }),
    };
  });
}
