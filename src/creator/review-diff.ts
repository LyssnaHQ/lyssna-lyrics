import type { Line, Lyrics } from "./types";
import { suffixChoices } from "./sequence-alignment";

export interface DiffLine {
  text: string;
  startMs?: number;
}
export type DiffRow =
  | { kind: "same"; text: string; retimed: boolean }
  | { kind: "added"; text: string }
  | { kind: "removed"; text: string };

// A line counts as retimed when its start moves more than this.
const RETIMED_MS = 40;

// Normalize each line once. Identical drafts and ordinary retiming passes
// need no suffix index. Only build it after the first differing line.
function compareLines<T>(
  base: T[], head: T[], key: (line: T) => string,
  same: (before: T, after: T) => void,
  removed: (line: T) => void, added: (line: T) => void,
) {
  const left = base.map(key);
  const right = head.map(key);
  let i = 0, j = 0;
  while (i < left.length && j < right.length && left[i] === right[j]) same(base[i++], head[j++]);
  if (i < left.length && j < right.length) {
    const masks = new Map<string, bigint>();
    for (let row = i; row < left.length; row++) {
      const bit = 1n << BigInt(left.length - 1 - row);
      masks.set(left[row], (masks.get(left[row]) ?? 0n) | bit);
    }
    const skipHead = suffixChoices(left.length, right, j, text => masks.get(text) ?? 0n);
    while (i < left.length && j < right.length) {
      if (left[i] === right[j]) same(base[i++], head[j++]);
      else if (skipHead(i, j)) added(head[j++]);
      else removed(base[i++]);
    }
  }
  while (i < left.length) removed(base[i++]);
  while (j < right.length) added(head[j++]);
}

/** Match lines by text and flag timing changes on matched lines. */
export function diffLines(base: DiffLine[], head: DiffLine[]): DiffRow[] {
  const out: DiffRow[] = [];
  compareLines(base, head, line => line.text.trim().toLowerCase(),
    (before, after) => out.push({
      kind: "same", text: after.text,
      retimed: before.startMs !== undefined && after.startMs !== undefined &&
        Math.abs(before.startMs - after.startMs) > RETIMED_MS,
    }),
    line => out.push({ kind: "removed", text: line.text }),
    line => out.push({ kind: "added", text: line.text }),
  );
  return out;
}

const EDIT_KINDS = [
  "Lyrics",
  "Sections",
  "Singers",
  "Syllables",
  "Timing",
  "Background vocals",
  "Translations",
  "Romanization",
] as const;
export type EditKind = (typeof EDIT_KINDS)[number];

const lineKey = (line: Line) =>
  `${line.background ? "bg:" : ""}${line.text.trim().toLowerCase()}`;
const voicedWords = (line: Line) =>
  line.words
    .filter((word) => word.sung_by)
    .map((word) => `${word.text.trim()}:${word.sung_by}`)
    .join("|");
const moved = (a: number, b: number) => Math.abs(a - b) > RETIMED_MS;

/** What sort of edit a submission is, with how many lines each kind touches,
 *  so a reviewer can tell a sections pass from a retime at a glance. */
export function editKinds(
  before: Lyrics,
  after: Lyrics,
): { kind: EditKind; lines: number }[] {
  const counts = new Map<EditKind, number>();
  const add = (kind: EditKind) => counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const unmatched = (line: Line) =>
    add(line.background ? "Background vocals" : "Lyrics");
  compareLines(before.lines, after.lines, lineKey, (a, b) => {
    if (
      (a.section ?? "") !== (b.section ?? "") ||
      (a.section_singer ?? "") !== (b.section_singer ?? "")
    )
      add("Sections");
    if (
      a.opposite !== b.opposite ||
      JSON.stringify(a.voiceColors) !== JSON.stringify(b.voiceColors) ||
      a.sung_by !== b.sung_by ||
      voicedWords(a) !== voicedWords(b)
    )
      add("Singers");
    const split = (line: Line) =>
      line.words.map((word) => word.text.trim()).join("|");
    if (split(a) !== split(b)) add("Syllables");
    else if (
      moved(a.start_ms, b.start_ms) ||
      moved(a.end_ms, b.end_ms) ||
      a.words.some(
        (word, at) =>
          moved(word.start_ms, b.words[at].start_ms) ||
          moved(word.end_ms, b.words[at].end_ms),
      )
    )
      add("Timing");
    if (a.translation.trim() !== b.translation.trim()) add("Translations");
    if (a.romanization.trim() !== b.romanization.trim()) add("Romanization");
  }, unmatched, unmatched);
  return EDIT_KINDS.filter((kind) => counts.has(kind)).map((kind) => ({
    kind,
    lines: counts.get(kind)!,
  }));
}
