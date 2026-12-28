import { isString } from "../value-types";
import { ttmlParagraphs } from "./ttml-export";
import { hasLyssnaSession, lyssnaAccountRequest } from "../lyssna-account";
import { lyssnaRequest } from "../lyssna-api";
import { readActAs, withActAs } from "../lyssna-act-as";
import { normalizeIsrc } from "../spotify-track-metadata";
import { lineTimingOnly, timed } from "./line-timing";
import type { CreatorLine } from "./ttml-creator-model";

export type FormatOptions = {
  content_version?: "clean" | "explicit";
  disputes?: { issue_id: string; note?: string }[];
};
export type FormatIssue = {
  begin_ms?: number; end_ms?: number;
  rule: string; spans?: [number, number] | null;
  id: string; severity: "warning" | "error"; message: string; category: string;
  line: number | null; start: number; end: number; text: string; background: boolean;
  suggestion: string | null; alternatives?: string[]; disputable: boolean; disputed: boolean;
  split?: { action: "recut" | "merge"; current: string[]; suggested: string[]; source: string } | null;
};
export type FormatReport = {
  passed: boolean; enforced: boolean; needs_version: boolean;
  capitalisation?: { style: "normal" | "lowercase" | "uppercase"; source: "default" | "title" | "song"; title?: string | null };
  spelling?: { region: SpellingRegion; artist?: string | null };
  content_version: { used?: string; detected?: string; source?: string; override?: boolean };
  skipped: { rule: string; reason: string }[];
  lines: { index: number; text: string; spans?: { start: number; end: number }[]; background: { start: number; end: number }[] }[];
  issues: FormatIssue[];
};
export type CapitalisationStyle = NonNullable<FormatReport["capitalisation"]>["style"];

export type SpellingRegion = "american" | "british" | "canadian";
export type StyleOverride = { song_id: string; style: CapitalisationStyle } | { artist: string; region: SpellingRegion };

export async function saveFormatStyle(change: StyleOverride, account: string) {
  if (readActAs()) throw new Error("Stop acting as another user before changing formatting.");
  const path = "style" in change ? "styles" : "spelling-regions";
  const response = await lyssnaAccountRequest("/v1/admin/format-check/" + path, change, "PUT", account, true);
  if (!response?.ok) {
    const problem = await response?.json().catch(() => null);
    throw new Error(problem?.message || "Couldn't update the formatting preference.");
  }
}
export class FormatFailure extends Error {
  constructor(readonly check: FormatReport) {
    super("Lyssna found formatting errors. Open Check formatting in TTML Creator to review them.");
  }
}

export async function checkFormatting(ttml: string, context: { title?: string; artists?: string[]; spotify?: string; isrc?: string; submission?: string },
  options: FormatOptions) {
  const links = [];
  const isrc = normalizeIsrc(context.isrc);
  if (isrc) links.push({ platform: "isrc", external_id: isrc });
  if (context.spotify && /^[a-zA-Z0-9]{22}$/.test(context.spotify)) links.push({ platform: "spotify", external_id: context.spotify });
  const body = { ttml, title: context.title, artists: context.artists, ...options,
    ...(context.submission ? { submission_id: context.submission } : { links }) };
  const path = "/v1/format-check";
  const response = hasLyssnaSession()
    ? await lyssnaAccountRequest(readActAs() ? withActAs(path) : path, body, undefined, undefined, true)
    : await lyssnaRequest(path, { body, waitForInstall: true, reportUnavailable: true });
  if (!response?.ok) {
    const problem = await response?.json().catch(() => null);
    throw new Error(response?.status === 429 ? "Too many checks. Wait a moment and try again."
      : problem?.message || "Formatting review is unavailable. Your draft is unchanged.");
  }
  return await response.json() as FormatReport;
}

type Piece = { i: number; start: number; end: number };
type ReportLine = FormatReport["lines"][number];

// The API addresses exported spans. Never recut across a unit omitted from
// a partial export or apply a stale correction to a different occurrence.
function splitReplacement(line: CreatorLine, issue: FormatIssue, pieces: Piece[], baseSpan: number) {
  if (issue.rule !== "syllable_split" || !issue.split || !issue.spans) return;
  const { action, current, suggested } = issue.split;
  const [start, end] = issue.spans;
  if (!Array.isArray(current) || !Array.isArray(suggested) || current.length < 2 ||
      !Number.isInteger(start) || !Number.isInteger(end) || start < baseSpan || end - start + 1 !== current.length ||
      !suggested.every(part => isString(part) && part.trim()) || current.join("") !== suggested.join("")) return;
  const first = pieces[start - baseSpan];
  const last = pieces[end - baseSpan];
  if (!first || !last || last.i - first.i !== end - start || first.start > issue.start || last.end < issue.end) return;
  const word = line.units.slice(first.i, last.i + 1);
  if (word.some((unit, i) => unit.text !== current[i] || unit.sungBy !== word[0].sungBy || (i && !unit.joined))) return;
  const units = line.units.slice();
  if (action === "recut" && suggested.length === word.length) {
    word.forEach((unit, i) => { units[first.i + i] = { ...unit, text: suggested[i] }; });
  } else if (action === "merge" && suggested.length === 1) {
    if (word.some((unit, i) => unit.roman || !timed(unit) || (i && unit.start !== word[i - 1].end))) return;
    units.splice(first.i, word.length, { ...word[0], text: suggested[0], end: word.at(-1)!.end });
  } else return;
  return { ...line, units };
}

// Resolve the API's paragraph offsets once per report. A paragraph can contain
// multiple background rows, and partially timed exports omit untimed units.
export function formatTargets(lines: CreatorLine[], report: FormatReport, untimed: boolean) {
  if (!report.issues.length) return [];
  const paragraphs = untimed ? [] : ttmlParagraphs(lines).paragraphs;
  const indices = new Map<CreatorLine, number>();
  for (let i = 0; i < lines.length; i++) indices.set(lines[i], i);
  const texts = new Map<number, ReportLine>();
  for (const line of report.lines) texts.set(line.index, line);

  // Adjacent issues often point at the same exported words.
  let previous: ReturnType<typeof rangesForRow> | undefined;
  function rangesForRow(line: CreatorLine, source: ReportLine, bg: number) {
    const timedOnly = !untimed && !lineTimingOnly(line);
    let baseSpan = 0;
    if (timedOnly && bg >= 0) {
      const { lead, backgrounds } = paragraphs[source.index];
      for (let i = -1; i < bg; i++) {
        const row = i < 0 ? lead : backgrounds[i]?.line;
        if (row && !lineTimingOnly(row)) {
          for (const unit of row.units) if (timed(unit)) baseSpan++;
        }
      }
    }
    const base = bg >= 0 ? source.background[bg].start : 0;
    const pieces: Piece[] = [];
    let at = base;
    for (let i = 0; i < line.units.length; i++) {
      const unit = line.units[i];
      if (timedOnly && !timed(unit)) continue;
      const range = timedOnly ? source.spans?.[baseSpan + pieces.length] : undefined;
      const start = range?.start ?? (at + (at > base && !unit.joined ? 1 : 0));
      at = range?.end ?? start + unit.text.length;
      pieces.push({ start, end: at, i });
    }
    return { line, source, bg, pieces, timedOnly, baseSpan };
  }

  function resolve(issue: FormatIssue, source: ReportLine | undefined) {
    if (!source) return {};
    const paragraph = paragraphs[source.index];
    if (!untimed && !paragraph) return {};
    const { text } = source;
    const bg = issue.background
      ? source.background?.findIndex(range => issue.start >= range.start && issue.end <= range.end) ?? -1 : -1;
    const line = untimed ? lines[source.index] : issue.background ? paragraph.backgrounds[bg]?.line : paragraph.lead;
    if (!line || (issue.background && bg < 0)) return { text };
    const index = indices.get(line)!;
    if (previous?.source !== source || previous.bg !== bg || previous.line !== line)
      previous = rangesForRow(line, source, bg);
    const { pieces, timedOnly, baseSpan } = previous;
    const first = pieces.find(p => issue.start < p.end && issue.end >= p.start)
      ?? pieces.find(p => p.end === issue.start);
    const replace = (value: string, row = line): CreatorLine | undefined => {
      if (!first || text.slice(issue.start, issue.end) !== issue.text || value === issue.text) return;
      let from = issue.start, to = issue.end;
      const units = row.units.slice();
      const join = (i: number) => {
        units[i] = { ...units[i], joined: true, explicitSpace: undefined };
      };
      // A dash suggestion can also consume spaces beside a timed word.
      if (from === first.start - 1 && text[from] === " " && first.i > 0 && pieces.some(p => p.i === first.i - 1)) {
        if (value.startsWith(" ")) value = value.slice(1);
        else join(first.i);
        from++;
      }
      if (to === first.end + 1 && text[first.end] === " " && pieces.some(p => p.i === first.i + 1)) {
        if (value.endsWith(" ")) value = value.slice(0, -1);
        else join(first.i + 1);
        to--;
      }
      // Trim unchanged edges so a length change can stay inside one syllable.
      while (from < to && value && text[from] === value[0]) { from++; value = value.slice(1); }
      while (to > from && value && text[to - 1] === value.at(-1)) { to--; value = value.slice(0, -1); }
      const single = pieces.find(p => p.start <= from && p.end >= to);
      if (!single && value.length !== to - from) return;
      let cursor = from;
      for (const p of single ? [single] : pieces) {
        const start = Math.max(from, p.start), end = Math.min(to, p.end);
        if (!single && start >= end) continue;
        if (text.slice(cursor, start) !== value.slice(cursor - from, start - from)) return;
        const unit = units[p.i];
        if (unit.text !== text.slice(p.start, p.end)) return;
        const insert = single ? value : value.slice(start - from, end - from);
        const edited = unit.text.slice(0, start - p.start) + insert + unit.text.slice(end - p.start);
        if (!edited.trim()) return;
        units[p.i] = { ...unit, text: edited };
        cursor = end;
      }
      if (cursor !== to) return;
      return { ...row, units };
    };
    const split = timedOnly && issue.split && text.slice(issue.start, issue.end) === issue.text
      ? splitReplacement(line, issue, pieces, baseSpan) : undefined;
    return { text, index, unitIndex: first?.i, replace, split };
  }

  return report.issues.map(issue => {
    const source = issue.line == null ? undefined : texts.get(issue.line);
    const target = resolve(issue, source);
    const backgrounds = source?.background ?? [];
    const replace = (value: string, rows = lines): Map<number, CreatorLine> | undefined => {
      if (!source || target.index === undefined) return;
      const changes = new Map<number, CreatorLine>();
      // A single API case suggestion can cover the lead and every backing
      // vocal in the paragraph. Apply all changed ranges or none of them.
      if (!untimed && !issue.background && issue.category === "capitalisation" &&
          backgrounds.some(range => range.start < issue.end && range.end > issue.start)) {
        const { text } = source;
        if (value.length !== issue.end - issue.start || text.slice(issue.start, issue.end) !== issue.text) return;
        const ranges = [{ start: 0, end: backgrounds[0].start }, ...backgrounds];
        let cursor = issue.start;
        for (const [i, range] of ranges.entries()) {
          const start = Math.max(range.start, issue.start);
          const end = Math.min(range.end, issue.end);
          if (end <= start) continue;
          if (start < cursor || text.slice(cursor, start) !== value.slice(cursor - issue.start, start - issue.start)) return;
          cursor = end;
          const original = text.slice(start, end);
          const suggestion = value.slice(start - issue.start, end - issue.start);
          if (original === suggestion) continue;
          const part = resolve({ ...issue, start, end, text: original, background: i > 0 }, source);
          if (part.index === undefined) return;
          const row = part.replace?.(suggestion, rows[part.index]);
          if (!row) return;
          changes.set(part.index, row);
        }
        if (!changes.size || text.slice(cursor, issue.end) !== value.slice(cursor - issue.start)) return;
      } else {
        const row = target.replace?.(value, rows[target.index]);
        if (!row) return;
        changes.set(target.index, row);
      }
      return changes;
    };
    return { ...target, replace };
  });
}

// The server supplies every correction. Only apply the app's automatic
// categories, leaving ambiguous suggestions and disputes for the editor.
const automatic = new Set(["regional_spelling", "line_capital", "all_caps", "dashes", "quotes"]);
export function autoFix(lines: CreatorLine[], report: FormatReport, untimed: boolean,
  manual?: { targets: ReturnType<typeof formatTargets>; notes?: ReadonlyMap<string, string> }) {
  const style = report.capitalisation?.style;
  // Song-wide casing can cover several syllables, including backing vocals.
  // Accept only the exact case conversion suggested by the checker.
  const songCase = (issue: FormatIssue) => issue.category === "capitalisation" &&
    ((style === "lowercase" && issue.suggestion === issue.text.toLowerCase()) ||
     (style === "uppercase" && issue.suggestion === issue.text.toUpperCase()));
  const candidates = report.issues.map((issue, i) => ({ issue, i }))
    .filter(({ issue }) => issue.suggestion != null && !issue.disputed &&
      !manual?.notes?.has(issue.id) &&
      (manual ? !issue.split && !issue.alternatives?.some(value => value !== issue.suggestion)
        : automatic.has(issue.rule) || songCase(issue)))
    .sort((a, b) => b.issue.start - a.issue.start);
  if (!candidates.length) return;
  const targets = manual?.targets ?? formatTargets(lines, report, untimed);
  const next = lines.slice();
  const limits = new Map<number, number>();
  let fixed = 0;
  for (const { issue, i } of candidates) {
    const { index, replace } = targets[i];
    if (index === undefined || issue.end > (limits.get(index) ?? Infinity)) continue;
    const changes = replace(issue.suggestion!, next);
    if (!changes || [...changes.keys()].some(i => issue.end > (limits.get(i) ?? Infinity))) continue;
    // Missing words can change the apparent start of a line or leave a
    // syllable's hyphen at the end. Wait for the full lead or backing row.
    const needsFullLine = songCase(issue) || issue.rule === "line_capital" || issue.rule === "all_caps" || issue.rule === "dashes";
    if (needsFullLine && [...changes].some(([i, row]) => {
      const before = next[i];
      if (!untimed && !lineTimingOnly(before) && !before.units.every(timed)) return true;
      if (issue.rule !== "line_capital" || songCase(issue)) return false;
      const opening = before.units.findIndex(unit => /\p{L}/u.test(unit.text));
      return row.units.some((unit, at) => at !== opening && unit.text !== before.units[at].text);
    })) continue;
    for (const [i, row] of changes) {
      next[i] = row;
      limits.set(i, issue.start);
    }
    fixed++;
  }
  return fixed ? { lines: next, fixed } : undefined;
}
