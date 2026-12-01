import { useState } from "react";
import type { Host, Track } from "./host";
import { confirmedLocalTrackIsrc } from "./local-track-isrc";
import { lyricsChanged } from "./local-lyrics";
import { lyssnaAccountRequest } from "./lyssna-account";
import { lyssnaRequest } from "./lyssna-api";
import { revalidateLyssnaSong } from "./lyssna-provider";
import { SettingRow } from "./lyssna/setting-row";
import { normalizeIsrc } from "./spotify-track-metadata";

const choices = { automatic: null, winter: true, excluded: false } as const;
type Choice = keyof typeof choices;
type Decision = { fits: boolean; decided: boolean };
type Target = ({ songId: string; isrc?: string } | { songId?: undefined; isrc: string }) & { decision?: Decision };
type TrackResult = { song?: { id: string }; isrcs?: string[] };

async function readTarget(track: Track, host: Host): Promise<Target> {
  let match: TrackResult | undefined;
  let isrc = normalizeIsrc(track.isrc);
  if (track.local) {
    isrc = confirmedLocalTrackIsrc(track, host.duration());
    if (!isrc) throw new Error("Match this local file to its ISRC in the lyrics toolbar first.");
    const response = await lyssnaRequest(`/v1/tracks/resolve?q=${isrc}&local=true`);
    if (response?.ok) {
      const { tracks } = await response.json() as { tracks?: TrackResult[] };
      match = tracks?.[0];
    } else if (response?.status !== 404) throw new Error("Couldn’t look up this recording on Lyssna.");
  } else {
    if (!/^[\da-z]{22}$/i.test(track.id)) throw new Error("Play a Spotify song to set its Winter effect.");
    const response = await lyssnaRequest(`/v1/tracks/spotify/${track.id}`);
    if (!response?.ok) throw new Error("Couldn’t look up this track on Lyssna. Try again.");
    match = await response.json() as TrackResult;
  }

  const songId = match?.song?.id;
  if (!songId) {
    if (!isrc && !track.local) isrc = normalizeIsrc(await host.lookupIsrc(track.id).catch(() => undefined)) ?? normalizeIsrc(match?.isrcs?.[0]);
    if (!isrc) throw new Error("Lyssna couldn’t find a song or ISRC for this recording.");
    return { isrc };
  }
  const response = await lyssnaRequest(`/v1/songs/${encodeURIComponent(songId)}`, { revalidate: true });
  if (!response?.ok) throw new Error("Couldn’t load this song’s Winter status.");
  const song = await response.json() as { gimmicks?: { winter?: Decision } };
  return { songId, isrc, decision: song.gimmicks?.winter };
}

function decisionChoice(decision?: Decision): Choice | "" {
  if (!decision) return "";
  return !decision.decided ? "automatic" : decision.fits ? "winter" : "excluded";
}

export function WinterGimmickSetting({ host, track, accountId }: { host: Host; track?: Track; accountId: string }) {
  const [target, setTarget] = useState<Target>();
  const [choice, setChoice] = useState<Choice | "">("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const current = () => !!track && host.track()?.id === track.id;

  async function run(action: () => Promise<void>) {
    if (!current()) {
      setMessage({ text: "The song changed. Try again for the current track.", error: true });
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try { await action(); }
    catch (error) { setMessage({ text: error instanceof Error ? error.message : "Couldn’t reach Lyssna. Try again.", error: true }); }
    finally { setBusy(false); }
  }

  const manage = () => track && run(async () => {
    const result = await readTarget(track, host);
    setTarget(result);
    setChoice(decisionChoice(result.decision));
  });

  const save = () => track && target && choice && run(async () => {
    const fits = choices[choice];
    const response = await lyssnaAccountRequest("/v1/gimmicks/winter", {
      fits, ...(target.songId ? { songs: [target.songId] } : { isrcs: [target.isrc] }),
    }, "PUT", accountId).catch(() => { throw new Error("Couldn’t confirm the change. Reopen this control to check the saved status."); });
    if (!response || response.status === 401) throw new Error("Sign in with your Lyssna admin account to mark songs.");
    if (response.status === 403) throw new Error("This Lyssna session can’t mark songs. Check your admin access.");
    if (!response.ok) throw new Error("Couldn’t save the Winter status. Try again.");
    const result = await response.json().catch(() => undefined) as { songs?: { fits: boolean }[]; isrcs?: { fits: boolean }[] } | undefined;
    const applies = (target.songId ? result?.songs?.[0]?.fits : result?.isrcs?.[0]?.fits) ?? fits;
    setTarget({ ...target, decision: { decided: fits !== null, fits: applies === true } });
    const status = choice === "automatic" ? "Automatic restored." :
      choice === "winter" ? "Marked as a winter song." : "Winter effect disabled for this song.";
    setMessage({ text: status });
    revalidateLyssnaSong(track.id, target.isrc);
    window.dispatchEvent(new CustomEvent(lyricsChanged, { detail: [track.id] }));
  });

  const decision = target?.decision;
  const status = decision && (decision.decided ? decision.fits ? "Winter song" : "No winter effect" : `Automatic · ${decision.fits ? "Winter effect applies in season" : "No winter effect"}`);
  const title = track ? `${track.title}${track.artists ? ` · ${track.artists}` : ""}` : undefined;
  return <>
    <SettingRow label="Mark song as winter" help={[title, status ?? (target?.isrc && !target.songId ? `Recording · ${target.isrc}` : undefined)].filter(Boolean).join(" · ")}
      keywords="admin seasonal snow snowfall song gimmick christmas effect classification"
      unavailable={track ? undefined : "Play a song to set its Winter effect."}>
      {target ? <div className="settings-actions">
        <select className="settings-select" aria-label="Winter effect for the current song" value={choice} disabled={busy}
          onChange={(event) => setChoice(event.currentTarget.value as Choice)}>
          <option value="" disabled>Choose status</option>
          <option value="winter">Winter song</option>
          <option value="excluded">No winter effect</option>
          <option value="automatic">Automatic</option>
        </select>
        <button type="button" className="pill outline" disabled={busy || !choice || choice === decisionChoice(decision)}
          onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="pill outline" disabled={busy} onClick={() => { setTarget(undefined); setMessage(undefined); }}>Close</button>
      </div> : <button type="button" className="pill outline" disabled={!track || busy} onClick={() => void manage()}>{busy ? "Looking up…" : "Manage"}</button>}
    </SettingRow>
    {message && <p className="settings-alert" role={message.error ? "alert" : "status"}>{message.text}</p>}
  </>;
}
