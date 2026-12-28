import { isString } from "../value-types";
import { ChevronDown } from "lucide-react";
import { capital, plain, reducedGroups, summaryParts, type CreditRow } from "./credit-breakdown";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Host } from "../host";
import { assistRequest } from "../assist-request";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaSessionIdentity } from "../lyssna-account";
import { readActAs, withActAs } from "../lyssna-act-as";
import { retryAfterMs } from "../retry-after";
import { submissionBody } from "../lyssna-submission";
import { assistHints, type DraftAssist } from "./assist";
import type { FormatOptions } from "./format-report";
import { creatorSpotifyTrack } from "./track-metadata";
import type { CreatorLine } from "./ttml-creator-model";
import type { Track, Lyrics } from "./types";

type Estimate = {
  current: { share: number }; estimated: { share: number }; change: { share: number };
  basis: "served" | "apple_music" | "none";
  summary: Record<string, number>;
  breakdown?: CreditRow[];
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

export function CreditPreview(props: Props) {
  const [result, setResult] = useState<Estimate | string | null>();
  const { host, track, localIsrc, apple, lines, draft, xml, format } = props;
  const opened = useRef(props.corrected);
  useEffect(() => {
    let live = true;
    setResult(undefined);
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
  if (result === undefined) return <section className="submit-check-estimate">
    <h4>Your estimated credit</h4>
    <div className="submit-check-card submit-check-credit loading">
      <div className="submit-check-share">
        <b aria-hidden="true">--%</b>
        <span role="status">Estimating your credit...</span>
      </div>
      <div className="submit-check-bar" />
    </div>
  </section>;
  if (isString(result)) return <p className="submit-check-note" role="status">{result}</p>;
  return <Credit estimate={result} />;
}

const BASIS = {
  served: "Compared with the approved lyrics.",
  apple_music: "Compared with Apple Music.",
  none: "First sync for this song.",
};

function Item({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <strong>{title}</strong>
      <small>{children}</small>
    </li>
  );
}

function Credit({ estimate }: { estimate: Estimate }) {
  const { current, estimated, change, verification, summary, basis } = estimate;
  const approximate = ["unavailable", "nothing_to_compare"].includes(
    verification.status,
  );
  const parts = summaryParts(summary);
  const reduced = reducedGroups(estimate.breakdown ?? []);
  const kept = Math.min(current.share, estimated.share);
  return (
    <section className="submit-check-estimate" aria-label="Your estimated credit">
      <h4>Your estimated credit{approximate && " (approximate)"}</h4>
      <div className="submit-check-card submit-check-credit">
        <div className="submit-check-share">
          <b>{number(estimated.share)}%</b>
          <span>of this song's credit once approved</span>
          {change.share !== 0 && (
            <em className={change.share < 0 ? "down" : undefined}>
              <span>
                {change.share > 0 && "+"}
                {number(change.share)} {Math.abs(number(change.share)) === 1 ? "point" : "points"}
              </span>
            </em>
          )}
        </div>
        <div className="submit-check-bar" aria-hidden="true">
          <i style={{ width: `${kept}%` }} />
          <i
            className={change.share < 0 ? "down" : "up"}
            style={{ width: `${Math.abs(estimated.share - current.share)}%` }}
          />
        </div>
        <p>
          Now {number(current.share)}%. {BASIS[basis]}
          {approximate &&
            " Genius couldn't be checked, so your share may drop when you submit."}
        </p>
      </div>
      <details>
        <summary>How this was worked out <ChevronDown size={15} /></summary>
        <div className="submit-check-why">
          {parts.length > 0 && (
            <div className="submit-check-card">
              <h5>What you're adding</h5>
              <ul className="submit-check-items">
                {parts.map(([title, detail]) => (
                  <Item key={title} title={title}>
                    {detail}
                  </Item>
                ))}
              </ul>
            </div>
          )}
          {reduced.map((group, at) => (
            <div className="submit-check-card" key={at}>
              <h5>{group.title}</h5>
              <p>
                {group.reason && `${group.reason} `}
                {group.verified
                  ? "Checked by Lyssna."
                  : "Reported by the editor."}
              </p>
              <ul className="submit-check-items">
                {group.rows.map((row, index) => (
                  <Item key={index} title={row.title}>
                    {number(row.credited)} of {number(row.full)} counted
                  </Item>
                ))}
              </ul>
            </div>
          ))}
          {!!verification.no_match?.length && (
            <div className="submit-check-card">
              <h5>Imports not found in the file</h5>
              <p>{capital(plain(verification.no_match))}</p>
            </div>
          )}
          {!!verification.unverified?.length && (
            <div className="submit-check-card">
              <h5>Reported by the editor only</h5>
              <p>{capital(plain(verification.unverified))}</p>
            </div>
          )}
          <div className="submit-check-card">
            <h5>Good to know</h5>
            <ul className="submit-check-notes">
              {estimate.notes?.map((note, at) => (
                <li key={at}>{note}</li>
              ))}
              {verification.status === "off" && <li>This server does not check Genius imports.</li>}
              <li>Correcting imported words or sections and retiming syllables by ear can earn full credit.</li>
            </ul>
          </div>
        </div>
      </details>
    </section>
  );
}
