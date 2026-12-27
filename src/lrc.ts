import { sortByStart } from "./timeline";
import { TimeFields } from "./time-fields";
import type { Line, Lyrics } from "./lyssna/types";

export function plainLine(text: string, start_ms = 0): Line {
  return { text, start_ms, end_ms: 0, words: [], translation: "", romanization: "", background: false, opposite: false };
}

// Consume each run of blank lines once, even when no metadata follows it.
export function plainLrc(text: string) {
  if (!/\[[a-z]+:/i.test(text)) return text;
  return text.replace(/^(?:\s*\[[a-z]+:[^\]\r\n]*\][\t ]*$|(\s+))/gim, "$1");
}

export function importedLrc(text: string, duration: number) {
  return fromLrc("Imported LRC", text, undefined, duration);
}

// Local files use their own content for the untimed fallback. Defer stripping
// metadata until we know there are no timed lyrics.
export function fromLrc(source: string, synced: string, plain: string | undefined, duration: number): Lyrics | undefined {
  const offset = Number(/^\[offset:([+-]?\d+)\]/im.exec(synced)?.[1] ?? 0);
  const lines: Line[] = [];
  for (const raw of /\[\d/.test(synced) ? synced.split("\n") : []) {
    const first = lines.length;
    const fields = new TimeFields(raw);
    let prefix = 0;
    for (let open; (open = fields.next("[")) >= 0;) {
      const start = fields.clock("lrc");
      if (start === undefined) continue;
      if (open === prefix) prefix = fields.at;
      if (prefix === raw.length) break;
      lines.push(plainLine("", Math.max(0, Math.round(start + offset))));
    }
    if (lines.length === first) continue;
    // All timestamps on this row share its text. Strip only leading tags.
    const text = raw.slice(prefix).trim();
    if (!text) {
      lines.length = first;
      continue;
    }
    for (let i = first; i < lines.length; i++) lines[i].text = text;
  }

  const timed = lines.length > 0;
  if (timed) {
    sortByStart(lines);
    for (let i = 0; i < lines.length; i++) {
      const item = lines[i];
      item.end_ms = lines[i + 1]?.start_ms ?? (duration > item.start_ms ? duration : item.start_ms + 5_000);
    }
  } else {
    for (const raw of (plain ?? plainLrc(synced)).split("\n")) {
      const text = raw.trim();
      if (text) lines.push(plainLine(text));
    }
  }
  if (lines.length) return { source, lines, synced: timed, instrumental: false };
}
