import { useLatest } from "../component-refs";
import { preventDefault, stopPropagation } from "../listen";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, LoaderCircle, ChevronDown, ExternalLink, LocateFixed, Send, X } from "lucide-react";
import { checkUploadHistory, type UploadReview } from "../lyssna-submission";
import { uploadNotice, uploadTerms } from "../first-upload-notice";
import { dismissOnBackdrop } from "../backdrop";
import { autoFix, checkFormatting, formatTargets, saveFormatStyle } from "./format-check";
import type { StyleOverride, FormatIssue, FormatOptions, FormatReport } from "./format-report";
import { cachedLyssnaProfile, lyssnaNeedsStaffAccess } from "../lyssna-account";
import { readActAs } from "../lyssna-act-as";
import { formatTime, type CreatorLine } from "./ttml-creator-model";
import { SyncDiff, type SyncComparison } from "./sync-diff";
import { CapitalizationException } from "./capitalization-exception";

type Context = Parameters<typeof checkFormatting>[1];

// Keep one history check through formatting corrections. A new submission gets a fresh check.
export function useUploadReview(request?: Promise<unknown>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ request: Promise<unknown>; attempt: number; review?: UploadReview; error?: string }>();
  useEffect(() => {
    if (!request) {
      setResult(undefined);
      return;
    }
    let live = true;
    void checkUploadHistory().then(review => {
      if (live) setResult({ request, attempt, review });
    }, error => {
      if (live) setResult({ request, attempt, error: error instanceof Error ? error.message : String(error) });
    });
    return () => { live = false; };
  }, [request, attempt]);
  const current = result && result.request === request && result.attempt === attempt ? result : undefined;
  return { review: current?.review, error: current?.error, retry: () => setAttempt(n => n + 1) };
}

export function useLiveFormatting(uri: string | undefined, revision: string | undefined, ttml: string,
  { spotify, isrc, submission, title, artists }: Context, options: FormatOptions | undefined, paused: boolean) {
  // Live, manual and submission checks share one upload slot. Superseded
  // requests drop out while waiting for the preceding upload to finish.
  const flight = useRef<Promise<void>>(undefined);
  const run = useCallback((xml: string, context: Context, choice: FormatOptions, live: () => boolean) => {
    const result = (flight.current ?? Promise.resolve()).then(() => live() ? checkFormatting(xml, context, choice) : undefined);
    flight.current = result.then(() => {}, () => {});
    return result;
  }, []);
  const content_version = options?.content_version;
  const disputes = options?.disputes;
  const draft = useMemo(() => ttml && uri ? {
    uri, revision, ttml, context: { spotify, isrc, submission, title, artists }, options: { content_version, disputes },
  } : undefined, [uri, revision, ttml, spotify, isrc, submission, title, artists, content_version, disputes]);
  const [result, setResult] = useState<{ draft: typeof draft; report?: FormatReport; error?: string }>();
  const current = draft && result?.draft === draft ? result : undefined;
  useEffect(() => {
    if (!draft || paused || current) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void run(draft.ttml, draft.context, draft.options, () => live).then(
        report => { if (live && report) setResult({ draft, report }); },
        error => { if (live) setResult({ draft, error: String(error) }); },
      );
    }, 900);
    return () => { live = false; window.clearTimeout(timer); };
  }, [draft, paused, current, run]);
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
  const invalidate = useCallback(() => setResult(last => last?.draft === draft ? undefined : last), [draft]);
  return { report, status, indicator, onChecked, run, invalidate, pending: !!draft && !paused && !current };
}

export function FormatReview({ uploadCheck, credit, syncComparison, run, invalidate, artist, songId, anchor, ttml, lines, context, options, initial, onChecked, onOptions, onClose, onGo, locked, coverage, onConfirm, action }: {
  uploadCheck?: ReturnType<typeof useUploadReview>;
  credit?: React.ReactNode;
  syncComparison?: SyncComparison;
  invalidate(): void;
  run: ReturnType<typeof useLiveFormatting>["run"];
  artist?: string;
  songId?: string;
  anchor?: DOMRect;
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
  onGo(line: number, unit: number, replacement?: ReadonlyMap<number, CreatorLine>): void;
  locked: boolean;
}) {
  const [report, setReport] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(!initial);
  const [filter, setFilter] = useState("all");
  const [request, setRequest] = useState<FormatOptions | undefined>(() => initial ? undefined : options);
  const [checked, setChecked] = useState(options);
  const targets = useMemo(() => report ? formatTargets(lines, report, coverage === "untimed") : [], [report, lines, coverage]);
  const { spotify, isrc, submission, title, artists } = context;
  const checkedCallback = useLatest(onChecked);
  useEffect(() => {
    if (!request) return;
    let live = true;
    setError("");
    setBusy(true);
    void run(ttml, { spotify, isrc, submission, title, artists }, request, () => live).then(result => {
      if (!live || !result) return;
      setChecked(request);
      setReport(result);
      checkedCallback.current(ttml, request, result);
    }).catch(err => {
      if (live) setError(err instanceof Error ? err.message : String(err));
    }).finally(() => {
      if (live) {
        setRequest(undefined);
        setBusy(false);
      }
    });
    return () => { live = false; };
  }, [request, ttml, spotify, isrc, submission, title, artists, run]);
  const disputes = options.disputes ?? [];
  const notes = useMemo(() => {
    if (!options.disputes?.length) return;
    const result = new Map<string, string>();
    // Preserve the first note for an issue if the draft has duplicates.
    for (let i = options.disputes.length - 1; i >= 0; i--) {
      const { issue_id, note } = options.disputes[i];
      result.set(issue_id, note ?? "");
    }
    return result;
  }, [options.disputes]);
  const dirty = checked.content_version !== options.content_version || checked.disputes !== options.disputes;
  const [saving, setSaving] = useState<StyleOverride>();
  const [styleError, setStyleError] = useState("");
  const account = cachedLyssnaProfile();
  const moderator = account?.id && (account.role === "moderator" || account.role === "admin") &&
    !lyssnaNeedsStaffAccess(true) && !readActAs();
  const capital = report?.capitalisation;
  const spelling = report?.spelling;
  const primary = spelling?.artist || artist;
  const style = saving && "style" in saving ? saving.style : capital?.style;
  const region = saving && "region" in saving ? saving.region : spelling?.region;
  const version = report?.content_version;
  const pending = busy || !!request || !!saving;
  const batch = useMemo(() => report && !locked && !dirty && !pending && !error
    ? autoFix(lines, report, coverage === "untimed", { targets, notes }) : undefined,
    [report, locked, dirty, pending, error, lines, coverage, targets, notes]);
  const clean = report?.passed && !report.needs_version && !report.issues.length && !report.skipped.length;
  const first = uploadCheck?.review?.first;
  const blocked = pending || dirty || !!error || !report || (report.enforced && !report.passed);
  const artistNames = artists?.join(", ");
  const recheck = (next: FormatOptions) => {
    onOptions(next);
    setRequest(next);
  };
  const saveStyle = async (change: StyleOverride) => {
    if (!moderator || !account?.id || pending) return;
    setStyleError("");
    setSaving(change);
    try {
      await saveFormatStyle(change, account.id);
      invalidate();
      setRequest({ ...options });
    } catch (err) {
      setStyleError(String(err));
    } finally {
      setSaving(undefined);
    }
  };
  const { groups, errors, warnings } = useMemo(() => {
    let errors = 0, warnings = 0;
    const result = new Map<string, number[]>();
    report?.issues.forEach((issue, i) => {
      const disputed = notes?.has(issue.id);
      if (issue.severity === "error" && !issue.disputed && !disputed) errors++;
      if (issue.severity === "warning") warnings++;
      if (filter !== "all" && (filter !== issue.severity || disputed)) return;
      const group = result.get(issue.category);
      if (group) group.push(i);
      else result.set(issue.category, [i]);
    });
    const order = ["spelling", "punctuation", "spacing", "capitalisation", "brackets", "structure", "censoring", "content_version", "timing"];
    const rank = (key: string) => {
      const index = order.indexOf(key);
      return index < 0 ? order.length : index;
    };
    return { groups: [...result].sort(([a], [b]) => rank(a) - rank(b)), errors, warnings };
  }, [report, filter, notes]);
  const issueCounts = [
    errors && `${errors} ${errors === 1 ? "error" : "errors"}`,
    warnings && `${warnings} ${warnings === 1 ? "warning" : "warnings"}`,
  ].filter(Boolean).join(", ");
  const recheckButton = <button disabled={pending} onClick={() => setRequest({ ...options })}>{pending ? "Checking..." : "Recheck"}</button>;
  const formatResults = <>
    {(error || styleError) && <div role="alert">{error || styleError}</div>}
    {report && <>
      <p className="format-status" role="status">
        {dirty ? "Recheck to confirm changes." : !report.enforced ? "Advisory only. Uploads are allowed." :
          report.passed ? "Formatting passed." : "Resolve blocking errors before submitting."}
      </p>
      <div className="format-version">
        <span>{report.needs_version && !version?.used ? "Is this the explicit or clean version?" :
          version?.used ? `Censoring follows the ${version.used} version` : "Song version"}
          <small>{options.content_version ? "Your choice. Reviewers will see this." :
            version?.source === "spotify" ? "From Spotify" : version?.source === "apple_music" ? "From Apple Music" : "Automatic"}</small>
        </span>
        <span className="format-version-pick" role="group" aria-label="Song version">
          {(["explicit", "clean"] as const).map(name => <button key={name} disabled={pending}
            aria-pressed={(options.content_version ?? version?.used) === name}
            onClick={() => recheck({ ...options, content_version: name === version?.detected && !report.needs_version ? undefined : name })}>
            {name === "explicit" ? "Explicit" : "Clean"}</button>)}
        </span>
        {options.content_version && <button className="format-link" disabled={pending}
          onClick={() => recheck({ ...options, content_version: undefined })}>Use automatic</button>}
      </div>
      {style && <div className="format-version">
        <span>Capitalisation <strong>{({ normal: "Sentence case", lowercase: "lowercase", uppercase: "UPPERCASE" })[style]}</strong>
          {moderator && songId && <small>Applies to this song only</small>}</span>
        {moderator && songId && <span className="format-version-pick" role="group" aria-label="This song's capitalisation">
          {(["normal", "lowercase", "uppercase"] as const).map(next =>
            <button key={next} disabled={pending} aria-label={next} aria-pressed={style === next}
              onClick={() => next !== style && void saveStyle({ song_id: songId, style: next })}>
              {next === "normal" ? "Aa" : next === "lowercase" ? "aa" : "AA"}</button>)}
        </span>}
      </div>}
      {region && <div className="format-version">
        <span>Spelling <strong>{({ american: "American English", british: "British English", canadian: "Canadian English" })[region]}</strong>
          {moderator && primary && <small>Applies to every song led by {primary}</small>}</span>
        {moderator && primary && <span className="format-version-pick" role="group" aria-label={`${primary}'s spelling`}>
          {(["american", "british", "canadian"] as const).map(next =>
            <button key={next} disabled={pending} aria-label={next} aria-pressed={region === next}
              onClick={() => next !== region && void saveStyle({ artist: primary, region: next })}>
              {({ american: "US", british: "UK", canadian: "CA" })[next]}</button>)}
        </span>}
      </div>}
      {report.skipped.map(item => <p className="format-note" key={item.rule}>Skipped {item.rule} ({item.reason.replaceAll("_", " ")}).</p>)}
      <div className="format-actions">
        <div className="format-version-pick" role="group" aria-label="Filter issues">
          {Object.entries({ all: `All (${report.issues.length})`, error: `Errors (${errors})`, warning: `Warnings (${warnings})` })
            .map(([key, label]) => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
        <button className="primary" disabled={!batch} title="Apply unambiguous suggestions across all issues" onClick={() => {
          if (!batch) return;
          const changes = new Map<number, CreatorLine>();
          batch.lines.forEach((row, i) => { if (row !== lines[i]) changes.set(i, row); });
          const first = changes.keys().next().value;
          if (first !== undefined) onGo(first, 0, changes);
        }}>Fix all{batch && ` (${batch.fixed})`}</button>
      </div>
      {!groups.length && <p className="format-note">{report.issues.length ? "No matching issues." : "No problems found."}</p>}
      {groups.map(([category, indices]) => <section className="format-group" key={category}>
        <h4>{category === "content_version" ? "Song version" : category.replaceAll("_", " ")} <span>{indices.length}</span></h4>
        {indices.map(i => {
          const issue = report.issues[i];
          const { index, text, unitIndex = 0, replace, split } = targets[i];
          const note = notes?.get(issue.id);
          const fix = (value: string) => !locked && !pending ? replace?.(value) : undefined;
          return <FormatIssueRow key={issue.id} issue={issue} text={text} row={index} note={note}
            exception={moderator && account?.role === "admin" && account.id && !pending && !dirty && capital?.style === "normal" &&
              <CapitalizationException issue={issue} line={text} account={account.id}
                onSaved={() => { invalidate(); setRequest({ ...options }); }} />}
            onSplit={split && index !== undefined && !locked && !pending ? () => onGo(index, unitIndex, new Map([[index, split]])) : undefined}
            fixable={value => !!fix(value)} onFix={value => { const changes = fix(value); if (index !== undefined && changes) onGo(index, unitIndex, changes); }}
            onJump={() => { if (index !== undefined) onGo(index, unitIndex); }}
            canDispute={!pending && (note !== undefined || disputes.length < 200)}
            onDispute={note => {
              const rest = disputes.filter(d => d.issue_id !== issue.id);
              recheck({ ...options, disputes: note === null ? rest : [...rest, { issue_id: issue.id, note: note.trim() || undefined }] });
            }} />;
        })}
      </section>)}
    </>}
  </>;
  return <div className={`ttml-dialog-backdrop${anchor ? " format-popover" : ""}`} {...dismissOnBackdrop(onClose)}>
    <section className={`ttml-dialog format-panel${onConfirm ? " submit-check" : ""}`} role="dialog" aria-modal="true"
      aria-label={onConfirm ? "Review before submitting" : "Check formatting"}
      style={anchor ? { top: `clamp(8px, ${anchor.bottom + 6}px, 30vh - 8px)`,
        left: `clamp(8px, ${anchor.left + anchor.width / 2}px - var(--panel-width) / 2, 100% - var(--panel-width) - 8px)` } : undefined}
      onKeyDown={event => { if (event.key === "Escape") { stopPropagation(event); onClose(); } }}>
      {onConfirm ? <header>
        <span className="ttml-meta-icon"><Send size={18} /></span>
        <div className="submit-check-title">
          <h3 title={title}>{action === "resend" ? "Resend" : "Submit"} {title}</h3>
          {artistNames && <p title={artistNames}>{artistNames}</p>}
        </div>
        <button autoFocus className="ttml-meta-close" aria-label="Close submission review" onClick={onClose}><X size={16} /></button>
      </header> : <header className="format-panel-head">
        <strong>Formatting check</strong>
        <span className="ttml-format-beta">Beta</span>
        {recheckButton}
        <button autoFocus aria-label="Close formatting review" onClick={onClose}><X size={16} /></button>
      </header>}
      <div className={onConfirm ? "format-results submit-check-body" : "format-results"}>
        {onConfirm && uploadCheck && !uploadCheck.review && (uploadCheck.error
          ? <div role="alert" className="submit-check-card">{uploadCheck.error}
              <button onClick={uploadCheck.retry}>Try again</button>
            </div>
          : <p role="status" className="submit-check-note loading">Checking upload history...</p>)}
        {onConfirm && first && <section className="submit-check-card submit-check-first">
          <h4>Before your first upload</h4>
          <p>{uploadNotice}</p>
          <a href={uploadTerms} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Read the Lyssna terms</a>
        </section>}
        {syncComparison && <SyncDiff comparison={syncComparison} />}
        {credit}
        {onConfirm ? <details className="submit-format" open={!!(error || styleError || dirty || (report && !clean))}>
          <summary><ChevronDown size={15} /><strong>Formatting check</strong><span className="ttml-format-beta">Beta</span>
            <span role="status">{pending ? "Checking..." : error ? "Check failed" : clean ? "Passed" :
              report?.needs_version ? "Choose a version" : issueCounts || "Review"}</span>
          </summary>
          <div className="submit-format-body">
            {recheckButton}
            {formatResults}
          </div>
        </details> : formatResults}
      </div>
      <footer className="format-fixes">
        {(!onConfirm || coverage !== "complete" || disputes.length > 0) && <small>
          {coverage === "untimed" ? "Checking untimed lyrics. Recheck after timing." :
            coverage === "partial" ? "Only exported lyrics are checked. Untimed words are omitted." : "Uses Lyssna's formatting rules."}
          {disputes.length > 0 && " Editing the lyrics clears disputes."}</small>}
        {onConfirm && <>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={blocked || syncComparison === "loading" || (!!uploadCheck && !uploadCheck.review)}
            onClick={onConfirm}><Send size={15} />{first ? "Agree and submit" : !clean && report ? `Acknowledge and ${action}` :
              action === "submit" ? "Submit" : "Resend"}</button>
        </>}
      </footer>
    </section>
  </div>;
}

const shown = (text: string) => (text.trim() ? text : text.replace(/ /g, "␣"));

function FormatIssueRow({
  exception,
  text, canDispute,
  issue,
  note,
  fixable,
  row,
  onFix,
  onSplit,
  onJump,
  onDispute,
}: {
  text?: string;
  exception?: React.ReactNode;
  canDispute: boolean;
  issue: FormatIssue;
  note?: string;
  fixable(value: string): boolean;
  row?: number;
  onFix: (replacement: string) => void;
  onSplit?: () => void;
  onJump: () => void;
  onDispute: (note: string | null) => void;
}) {
  const [arguing, setArguing] = useState(false);
  const [draft, setDraft] = useState(note ?? "");
  const fixes = [
    ...new Set(
      [issue.suggestion, ...(issue.alternatives ?? [])].filter(
        (fix): fix is string => fix !== null && fix !== undefined,
      ),
    ),
  ];
  const disputed = note !== undefined;
  const where =
    issue.line === null
      ? "Whole song"
      : `Line ${(row ?? issue.line) + 1}${issue.background ? ", backing vocal" : ""}`;
  return (
    <details
      className={`format-issue ${disputed ? "disputed" : issue.severity}`}
    >
      <summary>
        <span className="format-dot" aria-hidden />
        <span className="format-message">{issue.message}</span>
        <small>{where}</small>
        <ChevronDown size={14} className="format-chevron" aria-hidden />
      </summary>
      <div className="format-body">
        {text && (
          <p className="format-context" dir="auto">
            {text.slice(0, issue.start)}
            <mark>{shown(text.slice(issue.start, issue.end) || " ")}</mark>
            {text.slice(issue.end)}
          </p>
        )}
        {issue.begin_ms !== undefined && issue.end_ms !== undefined && (
          <p className="format-times">
            {formatTime(issue.begin_ms)} to {formatTime(issue.end_ms)}
          </p>
        )}
        <div className="format-fixes">
          {onSplit && issue.split && <button onClick={onSplit}>
            {issue.split.action === "merge" ? "Merge" : "Use"} <q>{issue.split.suggested.join("/")}</q>
          </button>}
          {fixes.map((fix) => (
            <button
              key={fix}
              onClick={() => onFix(fix)}
              disabled={!fixable(fix)}
              title={fixable(fix) ? undefined : "Fix this one by hand in the editor"}
            >
              {fix === "" ? (
                <>
                  Remove <q>{shown(issue.text)}</q>
                </>
              ) : issue.category === "capitalisation" && fixes.length === 1 ? (
                "Fix capitalisation"
              ) : (
                <>Use <q>{shown(fix)}</q></>
              )}
            </button>
          ))}
          {row !== undefined && (
            <button onClick={onJump}>
              <LocateFixed size={14} />
              Go to line
            </button>
          )}
        </div>
        {exception}
        {canDispute && issue.disputable &&
          issue.severity === "error" &&
          (disputed ? (
            <p className="format-disputed">
              Marked correct for review on submission.
              <button className="format-link" onClick={() => onDispute(null)}>
                Undo
              </button>
            </p>
          ) : arguing ? (
            <form
              className="format-dispute"
              onSubmit={(event) => {
                preventDefault(event);
                onDispute(draft);
                setArguing(false);
              }}
            >
              <textarea
                value={draft}
                maxLength={300}
                placeholder="Why is it right? A reviewer reads this."
                onChange={(event) => setDraft(event.target.value)}
              />
              <span>
                <button type="button" onClick={() => setArguing(false)}>
                  Cancel
                </button>
                <button type="submit" className="primary">
                  Include with submission
                </button>
              </span>
            </form>
          ) : (
            <button className="format-link" onClick={() => setArguing(true)}>
              This is right as written
            </button>
          ))}
      </div>
    </details>
  );
}
