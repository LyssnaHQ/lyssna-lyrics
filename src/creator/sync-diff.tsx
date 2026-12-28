import { isString } from "../value-types";
import { useEffect, useMemo, useState } from "react";
import type { Host } from "../host";
import { parseLocalTtml } from "../local-lyrics";
import { readLyssnaLyrics, withoutLinkOffset } from "../lyssna-provider";
import { within } from "../request-timeout";
import { creatorSpotifyTrack } from "./track-metadata";
import { revisionTtml } from "./review-api";
import { compareSync, heading, voice, words, type Row } from "./sync-comparison";
import { formatTime } from "./ttml-creator-model";
import type { Line, Lyrics, Track } from "./types";

type Original = NonNullable<Lyrics["appleOriginal"]>;

type Baseline = { kind: "Apple Music" | "community sync" | "previous submission"; lyrics?: Lyrics };

export async function submissionBaseline(host: Host, track: Track, source: Lyrics | undefined,
  original: Original | undefined, revision: string | undefined, previous: Lyrics | undefined,
  localIsrc?: string): Promise<Baseline | undefined> {
  if (revision) {
    const lyrics = previous ?? await within(revisionTtml(revision).then(xml => parseLocalTtml(xml)), 6000);
    return { kind: "previous submission", lyrics };
  }
  if (original) {
    const matches = (lyrics?: Lyrics | null) => lyrics?.appleOriginal?.apple_id === original.apple_id &&
      lyrics.appleOriginal.sha256 === original.sha256 ? lyrics : undefined;
    const target = { ...creatorSpotifyTrack(track), isrc: original.isrc };
    const lyrics = matches(source) ?? matches(await within(readLyssnaLyrics(target, host.lookupIsrc, "apple_music", track.duration_ms), 6000));
    // Older drafts also saved Apple references for line syncs.
    if (original.timing_kind === "word" || lyrics?.appleOriginal?.timing_kind === "word")
      return { kind: "Apple Music", lyrics };
  }
  const community = (lyrics: Lyrics): Baseline | undefined =>
    lyrics.synced && !lyrics.estimated_words && lyrics.lines.length &&
    (lyrics.timing_kind === "word" || (!lyrics.timing_kind && lyrics.lines.some(line => line.words.length)))
      ? { kind: "community sync", lyrics } : undefined;
  if (source?.source === "Lyssna") return community(source);
  const available = source?.available?.lyssna;
  if (available !== "word" && (available != null || source?.timing_kind === "line" || source?.estimated_words)) return;
  const target = creatorSpotifyTrack(track);
  const lyrics = await within(readLyssnaLyrics(track.is_local && localIsrc ? { ...target, isrc: localIsrc } : target,
    host.lookupIsrc, "lyssna", track.duration_ms), 6000);
  if (lyrics) return community(lyrics);
  if (available === "word") return { kind: "community sync" };
}

type Request = ReturnType<typeof submissionBaseline>;

export function useSyncComparison(request: Request | undefined, xml: string) {
  const [loaded, setLoaded] = useState<{ request: Request; base?: Baseline }>();
  useEffect(() => {
    if (!request) return;
    let live = true;
    void request.then(base => { if (live) setLoaded({ request, base }); });
    return () => { live = false; };
  }, [request]);
  const comparison = useMemo(() => {
    if (!request) return;
    if (loaded?.request !== request) return "loading" as const;
    const base = loaded.base;
    if (!base) return;
    if (!base.lyrics) return "unavailable" as const;
    try {
      const diff = compareSync(withoutLinkOffset(base.lyrics).lines, parseLocalTtml(xml).lines, base.kind === "Apple Music");
      return diff && { ...diff, kind: base.kind };
    } catch { return "unavailable" as const; }
  }, [loaded, request, xml]);
  return comparison;
}

export type SyncComparison = ReturnType<typeof useSyncComparison>;

function Side({ line, row, label }: { line: Line; row: Row; label: string }) {
  const groups = words(line);
  const section = heading(line);
  return <div className="sync-diff-side">
    <small>{label}</small>
    <div>
      {section && <strong>{section}</strong>}
      {row.changes.includes("Timing") && <time>{formatTime(line.start_ms)} - {formatTime(line.end_ms)}</time>}
      {row.changes.includes("Singers") && <small>{line.opposite ? "Right" : "Left"} · {[...new Set(line.words.map(part => voice(line, part)))].join(", ")}
        {line.voiceColors && Object.entries(line.voiceColors).map(([name, color]) => <span key={name} style={{ color }}> {name}</span>)}</small>}
      {line.background && <small>Background </small>}
      {groups.length ? groups.map((group, i) => {
        const split = row.splits.has(i);
        const timed = row.times.has(i);
        const text = group.map(p => p.text.trim()).join(split ? "·" : "");
        return <span key={i}>{i > 0 && " "}{split || timed
          ? <mark data-split={split} title={group.map(p => p.text.trim() + " " + formatTime(p.start_ms) + " - " + formatTime(p.end_ms)).join("\n")}>{text}</mark>
          : text}</span>;
      }) : line.text}
      {row.changes.includes("Translations") && <small>{line.translation || "No translation"}</small>}
      {row.changes.includes("Romanization") && <small>{line.romanization || "No romanization"}</small>}
    </div>
  </div>;
}

export function SyncDiff({ comparison }: { comparison: NonNullable<SyncComparison> }) {
  if (isString(comparison)) return <p role="status" className={`submit-check-note${comparison === "loading" ? " loading" : ""}`}>{comparison === "loading"
    ? "Comparing syncs..." : "The original sync could not be verified. Review your draft before submitting."}</p>;
  const { counts, rows, shift, kind } = comparison;
  const label = kind === "Apple Music" ? "Apple" : kind === "community sync" ? "Lyssna" : "Previous";
  const changes = rows.filter(row => row.changes.length);
  const splits = counts.get("Syllables");
  return <section className="sync-diff">
    <div className="sync-diff-summary">
      <h4>Changes from {kind === "Apple Music" ? kind : "the " + kind}</h4>
      {!!changes.length && <div className="sync-diff-counts">{[...counts].map(([kind, count]) =>
        <span key={kind} data-kind={kind}>{kind} <b>{count}</b></span>)}</div>}
    </div>
    {!!shift && <p>Common timing shift of {shift > 0 ? "+" : ""}{shift} ms.</p>}
    {changes.length ? <>
      <p>{!shift && counts.size === 1 && counts.has("Sections") ? "Only section headers changed." :
        counts.has("Lyrics") ? "Lyric text changed." : "No lead lyric text changed."}
        {splits && ` ${splits} ${splits === 1 ? "line has" : "lines have"} different syllable splits.`}</p>
      <details>
        <summary>Review changes by line</summary>
        {rows.map((row, i) => {
          if (!row.changes.length) {
            if (i && !rows[i - 1].changes.length) return null;
            let end = i + 1;
            while (end < rows.length && !rows[end].changes.length) end++;
            return <details key={i}><summary>{end - i} unchanged {end - i === 1 ? "line" : "lines"}</summary>
              {rows.slice(i, end).map(({ after }, j) => <div key={j}>{after!.text}</div>)}</details>;
          }
          return <div className="sync-diff-row" key={i}>
            <small>{formatTime((row.after ?? row.before)!.start_ms)} · {row.changes.join(", ")}</small>
            {row.before && <Side line={row.before} row={row} label={row.after ? label : "Removed"} />}
            {row.after && <Side line={row.after} row={row} label={row.before ? "Yours" : "Added"} />}
          </div>;
        })}
      </details>
    </> : <p>{shift ? "No other lyric changes detected." : "No lyric or timing changes detected."}</p>}
  </section>;
}
