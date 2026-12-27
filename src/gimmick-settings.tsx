import { ignoreFailure } from "./ignore-failure";
import { Dropdown } from "./dropdown";
import { useContext, useEffect, useState } from "react";
import { FeedbackNotice } from "./feedback-notice";
import type { Host, Track } from "./host";
import { confirmedLocalTrackIsrc } from "./local-track-isrc";
import { lyricsChanged } from "./local-lyrics";
import { lyssnaAccountRequest } from "./lyssna-account";
import { lyssnaRequest } from "./lyssna-api";
import { revalidateLyssnaSong } from "./lyssna-provider";
import { applyWinterStatus } from "./new-year";
import { matchesSetting, SettingRow, SettingsQuery } from "./lyssna/setting-row";
import { normalizeIsrc } from "./spotify-track-metadata";

const choices = { automatic: null, winter: true, excluded: false } as const;
const label = "Mark song as winter";
const keywords = "admin seasonal snow snowfall song gimmick christmas effect classification";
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
  if (songId) isrc ??= normalizeIsrc(match?.isrcs?.[0]);
  if (!songId) {
    if (!isrc && !track.local) isrc = normalizeIsrc(await host.lookupIsrc(track.id).catch(ignoreFailure)) ?? normalizeIsrc(match?.isrcs?.[0]);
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
  const query = useContext(SettingsQuery);
  const title = track ? `${track.title}${track.artists ? ` · ${track.artists}` : ""}` : undefined;
  const visible = matchesSetting(query, "Tools Account", label, keywords, title);
  const [target, setTarget] = useState<Target>();
  const [saving, setSaving] = useState<Choice>();
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    if (!track || !visible) return;
    let active = true;
    setMessage(undefined);
    void readTarget(track, host).then(result => {
      if (!active) return;
      setTarget(result);
      if (result.decision?.decided) refreshWinter(track.id, result.isrc);
    }).catch((error: unknown) => {
      if (active) setMessage({ text: error instanceof Error ? error.message : "Couldn’t reach Lyssna.", error: true });
    });
    return () => { active = false; };
  }, [track, host, visible]);

  async function save(choice: Choice) {
    if (!track || !target || saving) return;
    if (host.trackId() !== track.id) {
      setMessage({ text: "The song changed. Try again for the current track.", error: true });
      return;
    }
    setSaving(choice);
    setMessage(undefined);
    try {
      const fits = choices[choice];
      const response = await lyssnaAccountRequest("/v1/gimmicks/winter", {
        fits, ...(target.songId ? { songs: [target.songId] } : { isrcs: [target.isrc] }),
      }, "PUT", accountId);
      if (!response || response.status === 401) throw new Error("Sign in with your Lyssna admin account to mark songs.");
      if (response.status === 403) throw new Error("This Lyssna session can’t mark songs. Check your admin access.");
      if (!response.ok) throw new Error("Couldn’t save the Winter status. Try again.");
      const result = await response.json() as { songs?: { fits: boolean }[]; isrcs?: { fits: boolean }[] };
      const applies = (target.songId ? result.songs?.[0]?.fits : result.isrcs?.[0]?.fits) ?? fits;
      applyWinterStatus(track.id, applies);
      setTarget({ ...target, decision: { decided: fits !== null, fits: applies === true } });
      setMessage({ text: "Winter status saved." });
      refreshWinter(track.id, target.isrc);
    } catch (error) {
      setMessage({ text: error instanceof Error && error.name === "Error" ? error.message : "Couldn’t confirm the change. Reopen Account to check.", error: true });
    } finally { setSaving(undefined); }
  }

  const decision = target?.decision;
  const status = decision && (decision.decided ? decision.fits ? "Winter song" : "No winter effect" : `Automatic · ${decision.fits ? "Winter effect applies in season" : "No winter effect"}`);
  return <>
    <SettingRow label={label} help={[title, status ?? (target?.isrc && !target.songId ? `Recording · ${target.isrc}` : undefined)].filter(Boolean).join(" · ")}
      keywords={keywords}
      unavailable={track ? undefined : "Play a song to set its Winter effect."}>
      <Dropdown className="settings-select" aria-label="Winter effect for the current song" value={saving ?? decisionChoice(decision)}
        disabled={!target || !!saving} aria-busy={!!saving || (!!track && !target && !message)}
        onChange={choice => void save(choice as Choice)}>
        <option value="" disabled>{target ? "Choose status" : track && !message ? "Looking up…" : "Unavailable"}</option>
        <option value="winter">Winter song</option>
        <option value="excluded">No winter effect</option>
        <option value="automatic">Automatic</option>
      </Dropdown>
    </SettingRow>
    {message && <FeedbackNotice tone={message.error ? "error" : "success"}>{message.text}</FeedbackNotice>}
  </>;
}

function refreshWinter(trackId: string, isrc?: string) {
  revalidateLyssnaSong(trackId, isrc);
  window.dispatchEvent(new CustomEvent(lyricsChanged, { detail: [trackId] }));
}
