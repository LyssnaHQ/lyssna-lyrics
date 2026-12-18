import { useEffect, useMemo, useState } from "react";
import { revisionTtml, type RestoreLine, type ReviewSubmission, type reviewVersions } from "./review-api";

// Restore indices count XML paragraphs, including background parts in document order.
function paragraphs(ttml: string) {
  const doc = new DOMParser().parseFromString(ttml, "application/xml");
  if (doc.querySelector("parsererror")) return [];
  return Array.from(doc.getElementsByTagNameNS("*", "p"), (p, index) => {
    const time = p.getAttribute("begin") || p.querySelector("[begin]")?.getAttribute("begin");
    return `${index + 1}. ${time ? time + " " : ""}${p.textContent?.trim().replace(/\s+/g, " ")}`;
  });
}

export function ReviewVersions({ submission, events: versions, ttml, blocked, busy, restore }: {
  submission: ReviewSubmission;
  events: ReturnType<typeof reviewVersions>;
  ttml: string;
  blocked?: string;
  busy: boolean;
  restore(from: string, op: RestoreLine): Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [earlier, setEarlier] = useState<string[]>();
  const [from, setFrom] = useState(0);
  const [target, setTarget] = useState(0);
  const [mode, setMode] = useState<RestoreLine["op"]>("replace");
  const [error, setError] = useState("");
  const head = useMemo(() => open ? paragraphs(ttml) : [], [open, ttml]);
  useEffect(() => {
    if (!source || !open) return;
    let live = true;
    void revisionTtml(source).then(text => {
      if (live) setEarlier(paragraphs(text));
    }, () => { if (live) setError("Could not load this version. Select it again to retry."); });
    return () => { live = false; };
  }, [source, open]);

  if (!versions.length) return null;
  if (versions[0].revision_id !== submission.head_revision_id)
    return <p role="alert">A newer version is available. Reopen this submission before reviewing.</p>;
  const select = (id: string) => {
    setSource(id);
    setEarlier(undefined);
    setFrom(0);
    setTarget(0);
    setMode("replace");
    setError("");
  };
  const apply = async () => {
    setError("");
    try {
      await restore(source, mode === "insert" ? { op: mode, from, after: target }
        : mode === "remove" ? { op: mode, line: target } : { op: mode, from, line: target });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const pending = submission.status === "pending";
  return <div className="review-versions">
    <button aria-expanded={open} disabled={busy} onClick={() => { select(""); setOpen(!open); }}>
      Version history ({versions.length})
    </button>
    {open && <>
      <select aria-label="Submission version" value={source} disabled={busy} onChange={e => select(e.target.value)}>
        {versions.map(event => {
          const current = event.revision_id === submission.head_revision_id;
          return <option key={event.revision_id} value={current ? "" : event.revision_id}>
            v{event.version}{current ? " (current)" : ""} - {event.actor_name || "Deleted user"} - {new Date(event.at).toLocaleString()}
            {event.restored_version != null && ` - restored ${event.restored_lines} from v${event.restored_version}`}
          </option>;
        })}
        {submission.base_revision_id && <option value={submission.base_revision_id}>v0 - Original lyrics</option>}
      </select>
      {error && <p role="alert">{error}</p>}
      {source && !earlier && !error && <p role="status">Loading version...</p>}
      {source && earlier && !earlier.length && <p>Could not read the lines in this version.</p>}
      {(!source || !!earlier?.length) && <ol className="review-diff">
        {(source ? earlier! : head).map((line, i) => <li key={i}>
          {source && pending ? <button disabled={busy} aria-pressed={from === i} onClick={() => {
            setFrom(i);
            setTarget(Math.min(i, head.length - 1));
          }}>{line}</button> : line}
        </li>)}
      </ol>}
      {pending && source && !!earlier?.length && !!head.length && (blocked ? <p className="review-meta">{blocked}</p> : <>
        <select aria-label="Line action" value={mode} disabled={busy} onChange={e => {
          setMode(e.target.value as RestoreLine["op"]);
          if (target < 0) setTarget(0);
        }}>
          <option value="replace">Replace current line with earlier line {from + 1}</option>
          <option value="insert">Insert earlier line {from + 1} after...</option>
          <option value="remove">Remove current line</option>
        </select>
        <select aria-label="Current line" value={target} disabled={busy} onChange={e => setTarget(Number(e.target.value))}>
          {mode === "insert" && <option value={-1}>Before first line</option>}
          {head.map((line, i) => <option key={i} value={i}>{line}</option>)}
        </select>
        <p className="review-meta">Saves a new version for review.</p>
        <button disabled={busy} onClick={() => void apply()}>
          {mode === "remove" ? `Remove line ${target + 1}` : mode === "replace" ? `Replace line ${target + 1}` : "Insert line"}
        </button>
      </>)}
    </>}
  </div>;
}
