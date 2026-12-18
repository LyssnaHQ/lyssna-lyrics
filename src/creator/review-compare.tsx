import { useMemo, useState } from "react";
import { parseLocalTtml } from "../local-lyrics";
import { compareReview, diffLines, type ReviewComparison, type ReviewSubmission, type reviewVersions } from "./review-api";
import type { Lyrics } from "./types";

export function ReviewCompare({ submission, preview, versions }: {
  submission: ReviewSubmission; preview: Lyrics; versions: ReturnType<typeof reviewVersions>;
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("cached");
  const [apple, setApple] = useState("");
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ReviewComparison>();
  const changes = useMemo(() => {
    if (!result) return;
    try {
      const rows = (lyrics: Lyrics) => lyrics.lines.map(line => ({
        text: line.text, startMs: lyrics.synced ? line.start_ms : undefined,
      }));
      const original = rows(parseLocalTtml(result.ttml));
      if (original.length * preview.lines.length > 2_000_000) return;
      return diffLines(original, rows(preview)).filter(row => row.kind !== "same" || row.retimed);
    } catch { return; }
  }, [preview, result]);
  const compare = async () => {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      if (source === "apple" && !/^\d{1,15}$/.test(apple)) throw new Error("Enter a numeric Apple Music song ID.");
      if (source === "file" && (!file || file.size > 1048576)) throw new Error("Choose a TTML file up to 1 MiB.");
      setResult(await compareReview(submission, source === "cached" ? undefined
        : source === "apple" ? { apple_id: apple } : source === "file" ? { ttml: await file!.text() } : { revision_id: source }));
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  return <div className="review-versions">
    <button aria-expanded={open} disabled={busy} onClick={() => { setOpen(!open); setResult(undefined); setFile(undefined); }}>
      Compare TTML
    </button>
    {open && <>
      <select disabled={busy} aria-label="Compare submitted lyrics with" value={source} onChange={event => {
        setSource(event.target.value); setResult(undefined); setFile(undefined); setError("");
      }}>
        <option value="cached">Apple Music original (cached)</option>
        <option value="apple">Apple Music song ID</option>
        <option value="file">TTML file</option>
        {submission.base_revision_id && <option value={submission.base_revision_id}>Original revision</option>}
        {versions.filter(v => v.revision_id !== submission.head_revision_id).map(v =>
          <option key={v.revision_id} value={v.revision_id}>Version {v.version}</option>)}
      </select>
      {source === "apple" && <input disabled={busy} value={apple} placeholder="Apple Music song ID" inputMode="numeric"
        aria-label="Apple Music song ID" onChange={e => { setApple(e.target.value.trim()); setResult(undefined); }} />}
      {source === "file" && <>
        <input disabled={busy} type="file" accept=".ttml,.xml" aria-label="TTML file"
          onChange={e => { setFile(e.target.files?.[0]); setResult(undefined); }} />
        <span className="review-meta">Compare sends the file to Lyssna for analysis. Lyssna does not store it.</span>
      </>}
      <button disabled={busy} onClick={() => void compare()}>{busy ? "Comparing..." : "Compare"}</button>
      {error && <span role="alert">{error}</span>}
      {result && <>
        <strong>{result.percent.toFixed(1)}% match ({result.matched}/{result.total})</strong>
        <span>{result.basis === "words" ? "Text only. No timing credit." :
          `Text and timing, offset ${result.offset_ms} ms. ${result.counts ? "Meets" : "Below"} the edit threshold.`}</span>
        {result.apple_id && <span>Apple Music ID {result.apple_id}</span>}
        {result.text_total != null && <span>Text alone matched {result.text_matched}/{result.text_total} words.</span>}
        {result.median_ms != null && <span>Median timing difference after offset, {result.median_ms} ms.</span>}
        {result.length_fits === false && <strong>Recording lengths differ.</strong>}
        {!changes ? <span>Line comparison unavailable.</span> : !changes.length ? <span>No line text or start time changes detected.</span>
          : <ol className="review-diff">{changes.map((row, index) => <li key={index} data-kind={row.kind}>
            {row.kind === "same" ? "Retimed" : row.kind === "added" ? "Submitted" : "Original"} - {row.text}
          </li>)}</ol>}
      </>}
    </>}
  </div>;
}
