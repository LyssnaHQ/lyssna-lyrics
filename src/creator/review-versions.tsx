import { Dropdown, type DropdownOption } from "../dropdown";
import { useMemo, useState } from "react";
import { ttmlElements } from "../ttml-document";
import type { RestoreLine } from "./review-actions";

// Restore indices count XML paragraphs, including background parts in document order.
function paragraphs(ttml: string) {
  const doc = new DOMParser().parseFromString(ttml, "application/xml");
  if (doc.querySelector("parsererror")) return [];
  return ttmlElements(doc, "p").map((p, index) => {
    const time = p.getAttribute("begin") || p.querySelector("[begin]")?.getAttribute("begin");
    return `${index + 1}. ${time ? time + " " : ""}${p.textContent?.trim().replace(/\s+/g, " ")}`;
  });
}

export function RestoreLines({ source, previous, ttml, blocked, busy, restore }: {
  source: string;
  previous: string;
  ttml: string;
  blocked?: string;
  busy: boolean;
  restore(from: string, op: RestoreLine): Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const earlier = useMemo(() => open ? paragraphs(previous) : [], [open, previous]);
  const [from, setFrom] = useState(0);
  const [target, setTarget] = useState(0);
  const [mode, setMode] = useState<RestoreLine["op"]>("replace");
  const [error, setError] = useState("");
  const head = useMemo(() => open ? paragraphs(ttml) : [], [open, ttml]);
  const insert = mode === "insert";
  const lineOptions = useMemo(() => {
    const options = head.map<DropdownOption>((line, i) => [i, line]);
    if (insert) options.unshift([-1, "Before first line"]);
    return options;
  }, [head, insert]);
  const apply = async () => {
    setError("");
    try {
      await restore(source, insert ? { op: mode, from, after: target }
        : mode === "remove" ? { op: mode, line: target } : { op: mode, from, line: target });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return <div className="review-versions">
    <button aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>Restore lines</button>
    {open && <>
      {error && <p role="alert">{error}</p>}
      {!earlier.length && <p>Could not read the lines in this version.</p>}
      {!!earlier.length && <ol className="review-diff">
        {earlier.map((line, i) => <li key={i}>
          <button disabled={busy} aria-pressed={from === i} onClick={() => {
            setFrom(i);
            setTarget(Math.min(i, head.length - 1));
          }}>{line}</button>
        </li>)}
      </ol>}
      {!!earlier.length && !!head.length && (blocked ? <p className="review-meta">{blocked}</p> : <>
        <Dropdown aria-label="Line action" value={mode} disabled={busy} onChange={choice => {
          setMode(choice as RestoreLine["op"]);
          if (target < 0) setTarget(0);
        }}
          options={[
            ["replace", "Replace current line with earlier line " + (from + 1)],
            ["insert", "Insert earlier line " + (from + 1) + " after..."],
            ["remove", "Remove current line"],
          ]} />
        <Dropdown aria-label="Current line" value={target} disabled={busy} onChange={choice => setTarget(Number(choice))}
          options={lineOptions} />
        <p className="review-meta">Saves a new version for review.</p>
        <button disabled={busy} onClick={() => void apply()}>
          {mode === "remove" ? `Remove line ${target + 1}` : mode === "replace" ? `Replace line ${target + 1}` : "Insert line"}
        </button>
      </>)}
    </>}
  </div>;
}
