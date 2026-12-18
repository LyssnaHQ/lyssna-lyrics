import { hasLyssnaSession, lyssnaAccountRequest } from "../lyssna-account";
import { lyssnaRequest } from "../lyssna-api";
import { readActAs, withActAs } from "../lyssna-act-as";
import { normalizeIsrc } from "../spotify-track-metadata";
import { lineTimingOnly, timed, ttmlParagraphs, type CreatorLine } from "./ttml-creator-model";

export type FormatOptions = {
  content_version?: "clean" | "explicit";
  disputes?: { issue_id: string; note?: string }[];
};
export type FormatIssue = {
  begin_ms?: number; end_ms?: number;
  id: string; severity: "warning" | "error"; message: string; category: string;
  line: number | null; start: number; end: number; text: string; background: boolean;
  suggestion: string | null; alternatives?: string[]; disputable: boolean; disputed: boolean;
};
export type FormatReport = {
  passed: boolean; enforced: boolean; needs_version: boolean;
  capitalisation?: { style: "normal" | "lowercase" | "uppercase"; source: "default" | "artist" | "song"; artist?: string | null };
  content_version: { used?: string; detected?: string; source?: string; override?: boolean };
  skipped: { rule: string; reason: string }[];
  lines: { index: number; text: string; background: { start: number; end: number }[] }[];
  issues: FormatIssue[];
};
export type CapitalisationStyle = NonNullable<FormatReport["capitalisation"]>["style"];

export async function setArtistStyle(artist: string, style: CapitalisationStyle, account: string) {
  if (readActAs()) throw new Error("Stop acting as another user before changing artist styles.");
  const response = await lyssnaAccountRequest("/v1/admin/format-check/styles", { artist, style }, "PUT", account, true);
  if (!response?.ok) {
    const problem = await response?.json().catch(() => null);
    throw new Error(problem?.message || "Couldn't update the artist's capitalisation.");
  }
}
export class FormatFailure extends Error {
  constructor(readonly check: FormatReport) {
    super("Lyssna found formatting errors. Open Check formatting in TTML Creator to review them.");
  }
}

export async function checkFormatting(ttml: string, context: { spotify?: string; isrc?: string; submission?: string },
  options: FormatOptions) {
  const links = [];
  const isrc = normalizeIsrc(context.isrc);
  if (isrc) links.push({ platform: "isrc", external_id: isrc });
  if (context.spotify && /^[a-zA-Z0-9]{22}$/.test(context.spotify)) links.push({ platform: "spotify", external_id: context.spotify });
  const body = { ttml, ...options, ...(context.submission ? { submission_id: context.submission } : { links }) };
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

// The API counts exported paragraphs, including any nested background groups.
export function formatTargets(lines: CreatorLine[], report: FormatReport, untimed: boolean) {
  const { paragraphs } = ttmlParagraphs(lines);
  const indices = new Map(lines.map((line, i) => [line, i]));
  const texts = new Map(report.lines.map(line => [line.index, line]));
  return report.issues.map(issue => {
    if (issue.line == null) return {};
    const paragraph = paragraphs[issue.line];
    const source = texts.get(issue.line);
    if ((!untimed && !paragraph) || !source) return {};
    const bg = source.background?.findIndex(range => issue.start >= range.start && issue.end <= range.end) ?? -1;
    const line = untimed ? lines[issue.line] : issue.background ? paragraph.backgrounds[bg] : paragraph.lead;
    const text = source.text;
    if (!line || (issue.background && bg < 0)) return { text };
    const index = indices.get(line)!;
    const base = issue.background ? source.background[bg].start : 0;
    const units = untimed || lineTimingOnly(line) ? line.units : line.units.filter(timed);
    let offset = base;
    for (const [i, unit] of units.entries()) {
      if (i && !unit.joined) offset++;
      if (!text.startsWith(unit.text, offset)) break;
      const end = offset + unit.text.length;
      if (issue.start >= offset && issue.end <= end && text.slice(issue.start, issue.end) === issue.text) {
        const unitIndex = line.units.indexOf(unit);
        const replace = (value: string) => unit.text.slice(0, issue.start - offset) + value + unit.text.slice(issue.end - offset);
        return { text, index, unitIndex, replace };
      }
      offset = end;
    }
    return { text, index };
  });
}
