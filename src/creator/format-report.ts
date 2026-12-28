import { consumeProblem } from "../lyssna-api";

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

export class FormatFailure extends Error {
  constructor(readonly check: FormatReport) {
    super("Lyssna found formatting errors. Open Check formatting in TTML Creator to review them.");
  }
}

export async function submissionProblem(response?: Response) {
  const problem = await consumeProblem(response) as { error?: string; message?: string; check?: FormatReport } | null | undefined;
  if (problem?.error === "format_check_failed" && problem.check) throw new FormatFailure(problem.check);
  return problem;
}
