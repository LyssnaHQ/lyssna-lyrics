import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, LoaderCircle, X } from "lucide-react";
import { dismissOnBackdrop } from "../backdrop";
import { checkFormatting, formatTargets, type FormatOptions, type FormatReport } from "./format-check";
import type { CreatorLine } from "./ttml-creator-model";

type Context = Parameters<typeof checkFormatting>[1];

export function useLiveFormatting(uri: string | undefined, revision: string | undefined, ttml: string,
  { spotify, isrc, submission }: Context, options: FormatOptions | undefined, paused: boolean) {
  const content_version = options?.content_version;
  const disputes = options?.disputes;
  const draft = useMemo(() => ttml && uri ? {
    uri, revision, ttml, context: { spotify, isrc, submission }, options: { content_version, disputes },
  } : undefined, [uri, revision, ttml, spotify, isrc, submission, content_version, disputes]);
  const [result, setResult] = useState<{ draft: typeof draft; report?: FormatReport; error?: string }>();
  const current = draft && result?.draft === draft ? result : undefined;
  useEffect(() => {
    if (!draft || paused || current) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void checkFormatting(draft.ttml, draft.context, draft.options).then(
        report => { if (live) setResult({ draft, report }); },
        error => { if (live) setResult({ draft, error: String(error) }); },
      );
    }, 900);
    return () => { live = false; window.clearTimeout(timer); };
  }, [draft, paused, current]);
  // Reuse a manual check only for the same export and recording choices.
  const onChecked = useCallback((xml: string, checked: FormatOptions, report: FormatReport) => {
    if (draft && draft.ttml === xml && checked.content_version === content_version && checked.disputes === disputes)
      setResult({ draft, report });
  }, [draft, content_version, disputes]);
  const report = current?.report;
  const count = useMemo(() => report?.issues.filter(issue => issue.severity === "error" && !issue.disputed).length ?? 0, [report]);
  const warning = current?.error || report?.needs_version || report?.issues.length;
  const status = !draft ? "" : current?.error || (!report ? "Checking formatting..." :
    count ? `${count} formatting error${count === 1 ? "" : "s"}` : report.needs_version ? "Choose Clean or Explicit" :
    report.issues.length ? `No unresolved errors. ${report.issues.length} findings to review.` : "No formatting issues found");
  const indicator = !draft ? null : !current ? <LoaderCircle size={14} className="ttml-format-spin" /> :
    count ? <span className="ttml-format-count">{count}</span> :
    warning ? <AlertTriangle size={14} color="#ffbf68" /> : <Check size={15} color="#60df91" />;
  return { report, status, indicator, onChecked };
}

export function FormatReview({ ttml, lines, context, options, initial, onChecked, onOptions, onClose, onGo, locked, coverage, onConfirm, action }: {
  onChecked(ttml: string, options: FormatOptions, report: FormatReport): void;
  onConfirm?: () => void;
  action: "submit" | "resend";
  coverage: "untimed" | "partial" | "complete";
  ttml: string;
  lines: CreatorLine[];
  context: Context;
  options: FormatOptions;
  initial?: FormatReport;
  onOptions(value: FormatOptions): void;
  onClose(): void;
  onGo(line: number, unit: number, replacement?: string): void;
  locked: boolean;
}) {
  const [report, setReport] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(!initial);
  const [filter, setFilter] = useState("all");
  const [request, setRequest] = useState<FormatOptions | undefined>(() => initial ? undefined : options);
  const [checked, setChecked] = useState(options);
  const targets = useMemo(() => report ? formatTargets(lines, report, coverage === "untimed") : [], [report, lines, coverage]);
  const { spotify, isrc, submission } = context;
  useEffect(() => {
    if (!request) return;
    let live = true;
    setError("");
    setBusy(true);
    void checkFormatting(ttml, { spotify, isrc, submission }, request).then(result => {
      if (!live) return;
      setChecked(request);
      setReport(result);
      onChecked(ttml, request, result);
    }).catch(err => {
      if (live) setError(err instanceof Error ? err.message : String(err));
    }).finally(() => {
      if (live) {
        setRequest(undefined);
        setBusy(false);
      }
    });
    return () => { live = false; };
  }, [request, ttml, spotify, isrc, submission, onChecked]);
  const disputes = options.disputes ?? [];
  const errors = report?.issues.filter(i => i.severity === "error" && !disputes.some(d => d.issue_id === i.id)).length ?? 0;
  const warnings = report?.issues.filter(i => i.severity === "warning").length ?? 0;
  const dirty = checked.content_version !== options.content_version || checked.disputes !== options.disputes;
  return <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(onClose)}>
    <section className="ttml-dialog ttml-format" role="dialog" aria-modal="true" aria-label="Check formatting"
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <header><h3>{onConfirm ? "Review before submitting" : "Check formatting"} <span className="ttml-format-beta">Beta</span></h3>
        <button autoFocus aria-label="Close formatting review" onClick={onClose}><X size={16} /></button>
      </header>
      <div className="ttml-format-tools">
        <label className="ttml-format-recording">Recording <select className="settings-select" disabled={busy} value={options.content_version ?? ""} onChange={event => {
          const next = { ...options, content_version: (event.target.value || undefined) as FormatOptions["content_version"] };
          onOptions(next);
          setRequest(next);
        }}>
          <option value="">Auto{report?.content_version.detected ? ` (${report.content_version.detected})` : ""}</option>
          <option value="clean">Clean</option><option value="explicit">Explicit</option>
        </select></label>
        {(!dirty || !onConfirm || busy) && <button disabled={busy} onClick={() => setRequest({ ...options })}>{busy ? "Checking..." : "Recheck"}</button>}
      </div>
      {error && <div role="alert">{error}</div>}
      {report && <>
        <div role="status">
          {dirty ? "Recheck to confirm changes." : !report.enforced ? "Advisory only. Uploads are allowed." :
            report.passed ? "Formatting passed." : "Resolve blocking errors before submitting."}
          {report.needs_version && " Choose Clean or Explicit."}
          {report.skipped.map(item => <div key={item.rule}>Skipped {item.rule} ({item.reason.replaceAll("_", " ")}).</div>)}
        </div>
        <div className="ttml-format-tools">
          {Object.entries({ all: `All (${report.issues.length})`, error: `Errors (${errors})`, warning: `Warnings (${warnings})` })
            .map(([key, label]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
        <div className="ttml-format-results">
          {!report.issues.length && <strong>No issues found in the exported lyrics.</strong>}
          {report.issues.map((issue, i) => {
            const dispute = disputes.find(d => d.issue_id === issue.id);
            if (filter !== "all" && (filter !== issue.severity || dispute)) return null;
            const { index, text, unitIndex = 0, replace } = targets[i];
            const rest = disputes.filter(d => d.issue_id !== issue.id);
            return <article key={issue.id} data-level={dispute ? "disputed" : issue.severity}>
              <header>
                <strong>{dispute ? "Disputed" : issue.severity === "error" ? "Error" : "Warning"} - {issue.category.replaceAll("_", " ")}</strong>
                {index !== undefined && <button onClick={() => onGo(index, unitIndex)}>Go to line {index + 1}</button>}
              </header>
              {text && <div dir="auto">{text.slice(0, issue.start)}<mark>{text.slice(issue.start, issue.end) || "|"}</mark>{text.slice(issue.end)}</div>}
              <div>{issue.message}</div>
              {issue.suggestion != null && <div className="ttml-format-tools">Suggested
                {[...new Set([issue.suggestion, ...(issue.alternatives ?? [])])].map(value => {
                  const fixed = replace?.(value);
                  const label = value || "Delete flagged text";
                  return index !== undefined && fixed && !locked && !/\s/.test(fixed) && fixed !== lines[index].units[unitIndex].text
                    ? <button key={value} title="Apply this fix and return to the line" onClick={() => onGo(index, unitIndex, fixed)}>Apply {label}</button>
                    : <span key={value}>{label}</span>;
                })}
              </div>}
              {issue.disputable && issue.severity === "error" && report.enforced && <>
                <label><input type="checkbox" checked={!!dispute} disabled={busy || (!dispute && disputes.length >= 200)}
                  onChange={() => onOptions({ ...options, disputes: dispute ? rest : [...rest, { issue_id: issue.id }] })} />
                  Correct as written, send for review</label>
                {dispute && <input placeholder="Optional note for the reviewer" aria-label="Dispute note" maxLength={300}
                  value={dispute.note ?? ""} onChange={event => onOptions({ ...options,
                    disputes: [...rest, { ...dispute, note: event.target.value }] })} />}
              </>}
            </article>;
          })}
        </div>
      </>}
      <footer><span>{coverage === "untimed" ? "Checking untimed lyrics. Recheck after timing." :
        coverage === "partial" ? "Only exported lyrics are checked. Untimed words are omitted." : "Uses Lyssna's formatting rules."}
        {disputes.length > 0 && " Editing the lyrics clears disputes."}</span>
        {onConfirm ? <div className="ttml-format-tools">
          <button onClick={onClose}>Back to editor</button>
          {dirty ? <button className="primary" disabled={busy} onClick={() => setRequest({ ...options })}>
            Recheck changes
          </button> : <button className="primary" disabled={busy || !!error || !report || (report.enforced && !report.passed)}
            onClick={onConfirm}>Acknowledge and {action}</button>}
        </div> : <button className="primary" onClick={onClose}>Done</button>}</footer>
    </section>
  </div>;
}
