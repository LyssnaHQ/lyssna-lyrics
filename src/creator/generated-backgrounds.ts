import { ttmlLinesInSourceOrder } from "../local-lyrics";
import { textOf } from "./creator-text";
import { plain } from "./genius-tokens";
import { lineSpan } from "./line-timing";
import type { CreatorLine } from "./ttml-creator-model";
import type { Line, Lyrics } from "./types";

function appendToGroup<K, V>(groups: Map<K, V[]>, key: K, value: V) {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}

/** Restore the generated vocals an older Creator placed after every lead line. */
export function restoreGeneratedBackgroundOrder(lines: CreatorLine[], lyrics: Lyrics): CreatorLine[] {
  if (!lyrics.estimated_words) return lines;
  const lastLead = lines.findLastIndex(line => !line.background);
  if (lastLead < 0 || lastLead === lines.length - 1) return lines;
  if (!lyrics.lines.some(line => line.background && line.ttmlIndex === undefined)) return lines;

  // Generated vocals require an exact match. Mark duplicate keys as
  // ambiguous, even if one of the candidates has already been moved.
  const vocalKey = (start: number, end: number, text: string) =>
    start + " " + end + " " + plain(text);
  type Candidate = { index: number; start: number; end: number };
  const leads = new Map<string, Candidate[]>();
  const tail = new Map<string, number>();
  const starts: (number | undefined)[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const span = lineSpan(line, true);
    if (!span) continue;
    if (index <= lastLead) {
      appendToGroup(leads, plain(textOf(line)), { index, start: span.start, end: span.end });
      starts[index] = span.start;
    } else if (!line.part && !Number.isNaN(span.start) && !Number.isNaN(span.end)) {
      const key = vocalKey(span.start, span.end, textOf(line));
      tail.set(key, tail.has(key) ? -1 : index);
    }
  }
  const moved = new Set<number>();
  const after = new Map<number, CreatorLine[]>();
  let parent: Line | undefined;
  for (const vocal of ttmlLinesInSourceOrder(lyrics.lines)) {
    if (vocal.ttmlIndex !== undefined) {
      parent = vocal;
      continue;
    }
    if (!parent || !vocal.background) continue;
    const match = tail.get(vocalKey(vocal.start_ms, vocal.end_ms, vocal.text));
    if (match === undefined || match < 0 || moved.has(match)) continue;

    // The lead line only needs to overlap the source timing.
    const { start_ms: start, end_ms: end, background } = parent;
    let target = -1;
    for (const row of leads.get(plain(parent.text)) ?? []) {
      if (lines[row.index].background !== background || !(row.start < end && row.end > start)) continue;
      if (target >= 0) {
        target = -1;
        break;
      }
      target = row.index;
    }
    if (target < 0 || target === lastLead) continue;
    while (target < lastLead) {
      const next = lines[target + 1];
      if (!next.background || next.part || (starts[target + 1] ?? -Infinity) > vocal.start_ms) break;
      target++;
    }
    appendToGroup(after, target, lines[match]);
    moved.add(match);
  }
  if (!moved.size) return lines;
  const result: CreatorLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (moved.has(i)) continue;
    result.push(lines[i]);
    const extra = after.get(i);
    if (extra) for (const line of extra) result.push(line);
  }
  return result;
}
