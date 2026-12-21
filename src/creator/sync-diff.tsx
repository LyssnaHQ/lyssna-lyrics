import { useEffect, useMemo, useState } from "react";
import type { Host } from "../host";
import { parseLocalTtml } from "../local-lyrics";
import { readLyssnaLyrics, withoutLinkOffset } from "../lyssna-provider";
import { within } from "../remote-lyrics";
import { creatorSpotifyTrack } from "./track-metadata";
import { diffLines, revisionTtml } from "./review-api";
import { formatTime } from "./ttml-creator-model";
import type { Line, Lyrics, Track, Word } from "./types";

type Original = NonNullable<Lyrics["appleOriginal"]>;
type Change = "Sections" | "Syllables" | "Timing" | "Lyrics" | "Singers" | "Background vocals" | "Translations" | "Romanization";
type Row = { before?: Line; after?: Line; changes: Change[]; splits: Set<number>; times: Set<number> };
const heading = (line: Line) => [line.section, line.section_singer].filter(Boolean).join(" - ");
const moved = (a: number, b: number) => Math.abs(a - b) > 1;

// TTML spaces separate words. Adjacent timed spans within one word are syllables.
function words(line: Line) {
  const groups: Word[][] = [];
  let space = true;
  for (const part of line.words) {
    if (!part.text.trim()) {
      space ||= /\s/u.test(part.text);
      continue;
    }
    if (space || /^\s/u.test(part.text)) groups.push([]);
    groups[groups.length - 1].push(part);
    space = /\s$/u.test(part.text);
  }
  return groups;
}
const cuts = (parts: Word[]) => parts.slice(0, -1).map(part => part.text.trim().length).join(",");
const voice = (line: Line, part: Word) => part.sung_by ?? line.sung_by ?? "first";
function vocals(line: Line) {
  const runs: { singer: string; start: number }[] = [];
  let offset = 0;
  for (const part of line.words) {
    const length = part.text.replace(/[\p{P}\s]/gu, "").length;
    if (!length) continue;
    const singer = voice(line, part);
    if (runs.at(-1)?.singer !== singer) runs.push({ singer, start: offset });
    offset += length;
  }
  return JSON.stringify([line.opposite, line.voiceColors, runs]);
}

function compare(base: Lyrics, xml: string, apple: boolean) {
  const before = base.lines;
  const after = parseLocalTtml(xml).lines;
  if (before.length * after.length > 4_000_000) throw new Error("Too many lines to compare.");
  const key = (line: Line) => ({ text: line.text.replace(/[\p{P}\s]/gu, "") || line.text });
  const alignment = diffLines(before.map(key), after.map(key));
  let i = 0, j = 0;
  const rows: Row[] = alignment.map(op => ({
    before: op.kind === "added" ? undefined : before[i++],
    after: op.kind === "removed" ? undefined : after[j++],
    changes: [], splits: new Set(), times: new Set(),
  }));
  const deltas = rows.flatMap(({ before: a, after: b }) => a && b ? [b.start_ms - a.start_ms] : []).sort((a, b) => a - b);
  const median = deltas[Math.floor(deltas.length / 2)];
  const shift = deltas.length >= 4 && moved(median, 0) &&
    deltas.filter(d => !moved(d, median)).length >= deltas.length * 0.8 ? median : 0;
  const counts = new Map<Change, number>();
  let retained = false;
  let matched = 0;
  for (const row of rows) {
    const { before: a, after: b, changes, splits, times } = row;
    if (!a || !b) {
      changes.push((a ?? b)?.background ? "Background vocals" : "Lyrics");
      if ((a ?? b)?.section) changes.push("Sections");
    } else {
      matched++;
      if (a.text !== b.text) changes.push(a.background && b.background ? "Background vocals" : "Lyrics");
      if (heading(a) !== heading(b)) changes.push("Sections");
      if (a.background !== b.background) changes.push("Background vocals");
      if (vocals(a) !== vocals(b)) changes.push("Singers");
      if (a.translation !== b.translation) changes.push("Translations");
      if (a.romanization !== b.romanization) changes.push("Romanization");
      const old = words(a), next = words(b);
      const startMoved = moved(a.start_ms + shift, b.start_ms);
      retained ||= Math.abs(a.start_ms + shift - b.start_ms) <= 50;
      for (let k = 0; k < Math.max(old.length, next.length); k++) {
        const left = old[k], right = next[k];
        if (!left || !right) { times.add(k); continue; }
        const split = cuts(left) !== cuts(right);
        if (split) splits.add(k);
        const changed = moved(left[0].start_ms + shift, right[0].start_ms);
        retained ||= Math.abs(left[0].start_ms + shift - right[0].start_ms) <= 50;
        // Ignore new internal edges when only the syllable count changed.
        if (changed || moved(left.at(-1)!.end_ms + shift, right.at(-1)!.end_ms) ||
          (!split && left.some((part, n) => moved(part.start_ms + shift, right[n].start_ms) ||
            moved(part.end_ms + shift, right[n].end_ms)))) times.add(k);
      }
      if (splits.size) changes.push("Syllables");
      if (times.size || startMoved || moved(a.end_ms + shift, b.end_ms)) changes.push("Timing");
    }
    for (const change of changes) counts.set(change, (counts.get(change) ?? 0) + 1);
  }
  // Skip a complete retime. A uniform shift still uses the Apple sync.
  if (apple && matched && !retained) return;
  return { rows, counts, shift };
}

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
      const diff = compare(withoutLinkOffset(base.lyrics), xml, base.kind === "Apple Music");
      return diff && { ...diff, kind: base.kind };
    } catch { return "unavailable" as const; }
  }, [loaded, request, xml]);
  const kind = loaded?.request === request ? loaded?.base?.kind : undefined;
  return { comparison, estimate: kind === "Apple Music" || kind === "community sync" };
}

export type SyncComparison = ReturnType<typeof useSyncComparison>["comparison"];

function Side({ line, row, label }: { line: Line; row: Row; label: string }) {
  const groups = words(line);
  return <div className="sync-diff-side">
    <small>{label}</small>
    <div>
      {heading(line) && <strong>{heading(line)}</strong>}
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
  if (typeof comparison === "string") return <p className="format-note">{comparison === "loading"
    ? "Comparing syncs..." : "The original sync could not be verified. Review your draft before submitting."}</p>;
  const { counts, rows, shift, kind } = comparison;
  const label = kind === "Apple Music" ? "Apple" : kind === "community sync" ? "Lyssna" : "Previous";
  const changes = rows.filter(row => row.changes.length);
  const splits = counts.get("Syllables");
  return <section className="sync-diff">
    <strong>Changes from {kind === "Apple Music" ? kind : "the " + kind}</strong>
    {!!shift && <p>Common timing shift of {shift > 0 ? "+" : ""}{shift} ms.</p>}
    {changes.length ? <>
      <p>{!shift && counts.size === 1 && counts.has("Sections") ? "Only section headers changed." :
        counts.has("Lyrics") ? "Lyric text changed." : "No lead lyric text changed."}
        {splits && ` ${splits} ${splits === 1 ? "line has" : "lines have"} different syllable splits.`}</p>
      <div className="sync-diff-counts">{[...counts].map(([kind, count]) =>
        <span key={kind} data-kind={kind}>{kind} <b>{count}</b></span>)}</div>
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
