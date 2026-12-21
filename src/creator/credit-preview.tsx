import { useEffect, useRef, useState } from "react";
import type { Host } from "../host";
import { assistRequest } from "../assist-request";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaSessionIdentity } from "../lyssna-account";
import { readActAs, withActAs } from "../lyssna-act-as";
import { retryAfterMs } from "../lyssna-api";
import { submissionBody } from "../lyssna-submission";
import { assistHints, type DraftAssist } from "./assist";
import type { FormatOptions } from "./format-check";
import { creatorSpotifyTrack } from "./track-metadata";
import type { CreatorLine } from "./ttml-creator-model";
import type { Track, Lyrics } from "./types";

type Estimate = {
  current: { share: number }; estimated: { share: number }; change: { share: number };
  basis: "served" | "apple_music" | "none";
  summary: Record<string, number>;
  breakdown?: { label: string; reason?: string; withheld: number; credited: number; full: number; verified: boolean }[];
  verification: { status: string; no_match?: string[]; unverified?: string[] };
  notes?: string[];
};
type Props = { corrected: boolean; host: Host; track: Track; localIsrc?: string; apple?: Lyrics["appleOriginal"];
  lines: CreatorLine[]; draft?: DraftAssist; xml: string; format?: FormatOptions };
const unavailable = "Estimate unavailable";
const cache = new Map<string, { session?: symbol; expires: number; value: Estimate }>();
let queue = Promise.resolve();
let retryAt = 0;

async function estimate({ host, track, localIsrc, apple, lines, draft, xml, format }: Props, live: () => boolean) {
  if (!hasLyssnaSession()) return "Sign in to Lyssna to estimate credit.";
  const session = lyssnaSessionIdentity();
  const account = cachedLyssnaProfile()?.id;
  const acting = readActAs();
  const path = withActAs("/v1/credit-preview", acting);
  const target = creatorSpotifyTrack(track);
  const hints = assistHints(draft, lines, xml);
  const bytes = new TextEncoder().encode(JSON.stringify([account, path, track.uri, target.isrc, localIsrc, apple, format, xml, hints]));
  const key = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).join("-");
  const current = () => live() && session === lyssnaSessionIdentity() && acting?.id === readActAs()?.id;
  if (!current()) return unavailable;
  const hit = cache.get(key);
  if (hit && hit.session === session && hit.expires > Date.now()) return hit.value;
  if (Date.now() < retryAt) return unavailable;
  const { payload } = await submissionBody(xml, track.is_local && localIsrc ? { ...target, isrc: localIsrc } : target,
    host, apple, format, hints);
  if (!current()) return unavailable;
  const response = await assistRequest(path, payload, undefined, account);
  if (!current() || !response) return unavailable;
  if (response.status === 404) return null;
  if (response.status === 429) retryAt = Date.now() + (retryAfterMs(response.headers.get("Retry-After")) ?? 5000);
  if (response.status === 401) return "Sign in to Lyssna to estimate credit.";
  if (response.status === 403) return "Sign in again with permission to submit lyrics to estimate credit.";
  if (response.status === 422) {
    const { error } = await response.json();
    if (error === "invalid_ttml") return "Estimate unavailable. Check the TTML.";
    if (error === "invalid_link") return "Estimate unavailable. Check the song links.";
    if (error === "invalid_apple_original") return "Estimate unavailable. Lyssna couldn't verify the Apple Music sync.";
  }
  if (!response.ok) return unavailable;
  const value: Estimate = await response.json();
  if (!value?.summary || !value.verification || ![value.current?.share, value.estimated?.share, value.change?.share].every(Number.isFinite)) return unavailable;
  if (cache.size >= 8) cache.delete(cache.keys().next().value!);
  cache.set(key, { value, session, expires: Date.now() + 120000 });
  return value;
}

const number = (n: number) => Number(n.toFixed(2));
const names = (values: string[]) => values.map(value => value.replaceAll("_", " ")).join(", ");

export function CreditPreview(props: Props) {
  const [result, setResult] = useState<Estimate | string | null>("Estimating credit...");
  const { host, track, localIsrc, apple, lines, draft, xml, format } = props;
  const opened = useRef(props.corrected);
  useEffect(() => {
    let live = true;
    setResult("Estimating credit...");
    const timer = window.setTimeout(() => {
      opened.current = true;
      queue = queue.then(async () => {
        if (!live) return;
        const deadline = window.setTimeout(() => {
          if (live) setResult(unavailable);
          live = false;
        }, 15000);
        const result = await estimate(props, () => live).catch(() => unavailable);
        window.clearTimeout(deadline);
        if (live) setResult(result);
      });
    }, opened.current ? 2000 : 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [host, track, localIsrc, apple, lines, draft, xml, format]);
  if (result === null) return null;
  if (typeof result === "string") return <p className="format-note" role="status">{result}</p>;
  const { current, estimated, change, verification, summary, basis } = result;
  const reduced = result.breakdown?.filter(row => row.withheld > 0) ?? [];
  const approximate = ["unavailable", "nothing_to_compare"].includes(verification.status);
  return <section className="sync-diff">
    <strong>Your estimated credit{approximate && " (approximate)"}</strong>
    <div className="sync-diff-counts">
      <span>Current <b>{number(current.share)}%</b></span>
      <span>After approval <b>{number(estimated.share)}%</b></span>
      <span>Change <b>{change.share > 0 && "+"}{number(change.share)} points</b></span>
    </div>
    <p>{basis === "served" ? "Compared with approved lyrics." : basis === "apple_music" ? "Compared with Apple Music." : "First sync for this song."}</p>
    <p>Syllables timed automatically {summary.syllables_auto_timed}, manually {summary.syllables_manual}.
      {" "}Sections imported {summary.sections_imported}, edited by hand {summary.sections_manual}.</p>
    {approximate && <p>Genius couldn't be checked. Your share may drop when you submit.</p>}
    {verification.status === "off" && <p>This server does not check Genius imports.</p>}
    {!!verification.no_match?.length && <p>Lyssna found no matching imports for {names(verification.no_match)}.</p>}
    {!!verification.unverified?.length && <p>Reported by Creator only, {names(verification.unverified)}.</p>}
    {result.notes?.map((note, i) => <p key={i}>{note}</p>)}
    <details>
      <summary>How Lyssna estimated your credit</summary>
      {Object.entries(summary).filter(([key, n]) => n && !/^(sections|syllables)_/.test(key)).map(([key, n]) =>
        <p key={key}>{names([key])} <b>{n}</b></p>)}
      {reduced.map((row, i) => <div key={i}>
        <strong>{row.label}</strong>
        <p>{number(row.credited)} of {number(row.full)} units credited, {number(row.withheld)} withheld.
          {" "}{row.verified ? "Verified by Lyssna." : "Reported by Creator."} {row.reason}</p>
      </div>)}
      <p>Correcting imported words or sections and retiming syllables by ear can earn full credit.</p>
    </details>
  </section>;
}
