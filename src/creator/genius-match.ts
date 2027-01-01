import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { readLocal, removeLocal, writeLocalJson } from "../local-storage";
import { readActAs } from "../lyssna-act-as";
import { canReview } from "./review-api";
import { geniusTitle, otherVersion } from "./genius-title";
import type { Track } from "./types";
import { cachedLyssnaProfile, hasLyssnaSession, lyssnaAccountRequest, lyssnaSessionIdentity } from "../lyssna-account";
import { learnVoiceColors, type VoiceColorAnswer } from "./voice-suggestions";

type Query = { title: string; artist: string };
type Match = Partial<Query> & { id?: number; url?: string; manual?: boolean };
type Answer = { text?: string; song?: Match; voice_colors?: VoiceColorAnswer;
  original?: string; english?: string; reason?: string };
type Mode = "lyrics" | "translation" | "romanized";
export class TemporaryGeniusError extends Error {}
export class GeniusLookupError extends Error {}

type SharedMatch = { genius_id: number | null; url: string | null; title: string | null;
  artist: string | null; source: "user" | "reviewer" | "search" };
export type GeniusLink = {
  value: string; saved: boolean; shared: boolean; localOnly: boolean; locked: boolean; description: string;
  session: ReturnType<typeof lyssnaSessionIdentity>;
};
const noPage = "This recording is marked as having no Genius page.";
async function checkResponse(response?: Response) {
  if (response?.ok) return;
  if (response?.status === 403) {
    const body = await response.json().catch(ignoreFailure);
    throw new GeniusLookupError(body?.error === "match_locked" || body?.code === "match_locked"
      ? "Only reviewers can change this Genius match." : "Your account needs permission to submit Genius matches.");
  }
  if (response?.status === 401) throw new GeniusLookupError("Sign in to Lyssna again.");
  if (response?.status === 429 || response?.status === 503) throw new GeniusLookupError("Genius is busy. Try again later.");
  if (response?.status === 404) throw new GeniusLookupError("Genius couldn't find lyrics for that page.");
  if (response?.status === 400 || response?.status === 422) throw new GeniusLookupError("Check the Genius song link or ID.");
  throw new TemporaryGeniusError("Could not reach Lyssna for this Genius match.");
}

function page(input: string) {
  // Simple share links already have an encoded path. Leave URL normalization
  // (including Unicode, dot segments and nonstandard ports) to the browser.
  const slug = /^https?:\/\/(?:www\.)?genius\.com(\/[a-z0-9_%~-]+-lyrics)\/?(?:[?#]|$)/i.exec(input)?.[1];
  if (slug) return "https://genius.com" + slug;
  try {
    const url = new URL(input);
    if (!/^(?:www\.)?genius\.com$/i.test(url.hostname) || !/^https?:$/.test(url.protocol) ||
        !/^\/[^/]+-lyrics\/?$/i.test(url.pathname)) return;
    return "https://genius.com" + url.pathname.replace(/\/$/, "");
  } catch { return; }
}

function queries(track: Track): Query[] {
  // Prefer the song title. Keep the full catalog title as a fallback.
  const suffix = /\s*(?:[([]|[-–—]\s*)\s*from\s+(?:(?:the\s+)?(?:series|film|movie|show|soundtrack|motion picture)\b|["“])[^)\]]*[)\]]?\s*$/i;
  const base = track.name.replace(suffix, "").trim() || track.name;
  const credit = track.name.slice(base.length).toLowerCase();
  const artists = [...new Set(track.artists.map(a => a.name.trim()).filter(Boolean))];
  const title = geniusTitle(base, artists);
  if (!artists.length) artists.push("");
  const rank = (name: string) => Number(credit.includes(name.toLowerCase()));
  artists.sort((a, b) => rank(a) - rank(b));
  const choices = artists.map(artist => ({ title, artist }));
  if (title !== track.name) choices.push(...artists.map(artist => ({ title: track.name, artist })));
  return choices;
}

function publicLookup({ title, artist }: Query, romanized = false) {
  const url = new URL("https://lyssna.org/genius");
  url.search = new URLSearchParams({ v: "3", title: romanized ? title + " (Romanized)" : title,
    artist: romanized ? "Genius Romanizations" : artist }).toString();
  return url;
}

export function geniusMatch(track: Track, isrc?: string) {
  const key = "lyssna.genius." + (isrc || track.uri);
  const choices = queries(track);
  const first = choices[0];
  const conflicts = (match?: SharedMatch) =>
    match?.source === "search" && otherVersion(first.title, match);
  function read(): Match | undefined {
    try {
      const match: Match | null = JSON.parse(readLocal(key) || "null");
      // Old automatic links remember the unstripped query, not the page title.
      if (match && !match.manual && (match.title !== first.title || otherVersion(first.title, match))) return;
      return match ?? undefined;
    }
    catch { return; }
  }
  function save(match?: Match) {
    if (match) writeLocalJson(key, match);
    else removeLocal(key);
  }
  function parseLink(input: string) {
    const value = input.trim();
    const id = /^(?:https?:\/\/(?:www\.)?genius\.com\/songs\/)?([1-9]\d{0,14})\/?$/i.exec(value)?.[1];
    if (id) return { id: Number(id) };
    const url = page(value);
    if (!url) throw new Error("Paste a Genius lyrics URL or numeric song ID.");
    // Use the result so the production compiler retains the decoding check.
    try {
      if (!url.includes("%") || decodeURIComponent(url)) return { url };
    } catch { /* Malformed percent encoding. */ }
    throw new Error("Invalid Genius URL.");
  }

  const path = isrc && "/v1/genius/matches/" + encodeURIComponent(isrc);
  let revision = 0;
  async function stored(): Promise<SharedMatch | undefined> {
    if (!path) return;
    const response = await lyssnaAccountRequest(path);
    if (response?.status === 404) return;
    await checkResponse(response);
    return (await response!.json()).match;
  }

  async function inspect(): Promise<GeniusLink> {
    const shared = !!path && hasLyssnaSession();
    const saved = read();
    const match = shared ? await stored() : undefined;
    const session = lyssnaSessionIdentity();
    const locked = shared && (!!readActAs() || (match?.source === "reviewer" && !canReview(cachedLyssnaProfile()?.role)));
    const description = match
      ? [{ search: conflicts(match) ? "Skipped automatic match" : "Automatic match",
          user: "User match", reviewer: "Reviewer match" }[match.source],
          match.genius_id === null ? "No Genius page" : [match.artist, match.title].filter(Boolean).join(" - ")].join(". ")
      : shared ? saved?.manual ? "Local link only. Save to share it." : "No shared match yet."
        : "Saved on this device. Linked imports require Lyssna sign-in.";
    const localOnly = shared && !match && !!saved?.manual;
    return { session, shared, localOnly, locked, description,
      value: match ? match.url ?? String(match.genius_id ?? "") : saved?.url ?? String(saved?.id ?? ""),
      saved: shared ? !!match || localOnly : !!saved };
  }

  async function update(editor: GeniusLink, value: string | null | undefined) {
    if (editor.session !== lyssnaSessionIdentity() || editor.shared !== (!!path && hasLyssnaSession()))
      throw new GeniusLookupError("Account changed. Reopen the Genius menu.");
    const input = isString(value) ? parseLink(value) : undefined;
    if (editor.shared && path && !(editor.localOnly && value === undefined)) {
      if (editor.locked || readActAs()) throw new GeniusLookupError("This Genius match is locked.");
      const response = value === undefined ? await lyssnaAccountRequest(path, undefined, "DELETE")
        : await lyssnaAccountRequest(path, input ?? { none: true }, "PUT");
      await checkResponse(response);
      try { save(); } catch { /* The server has the correction. */ }
    } else {
      save(input && { manual: true, ...input });
    }
    revision++;
  }

  async function browserUrl() {
    const shared = path && hasLyssnaSession();
    const match = shared ? await stored() : undefined;
    if (match?.genius_id === null) throw new GeniusLookupError(noPage);
    const saved: Match | undefined = match
      ? conflicts(match) ? undefined : { url: match.url ?? undefined, id: match.genius_id ?? undefined }
      : read();
    const url = saved?.url && page(saved.url);
    if (url) return url;
    if (saved?.id) return "https://genius.com/songs/" + saved.id;
    const lookup = publicLookup(saved?.title && saved.artist ? { title: saved.title, artist: saved.artist } : first);
    lookup.searchParams.set("open", "1");
    return lookup.href;
  }

  async function lookup(mode: Mode): Promise<Answer> {
    const start = revision;
    const signed = hasLyssnaSession();
    const shared = !!isrc && signed;
    // Never send a device cache's ID ahead of a shared correction.
    const local = read();
    // Translation and romanization answers may omit the original page title.
    const preflight = local?.manual || mode !== "lyrics" || first.title !== track.name;
    const linked = shared && preflight ? await stored() : undefined;
    if (linked?.genius_id === null) throw new GeniusLookupError(noPage);
    const saved = !shared || (local?.manual && !linked) ? local : undefined;
    let useIsrc = shared && !conflicts(linked);
    if ((saved?.manual || mode === "translation") && !signed) throw new GeniusLookupError("Sign in to Lyssna to use this Genius link.");
    const candidates = choices.slice();
    if (saved?.title && saved.artist) candidates.unshift({ title: saved.title, artist: saved.artist });
    const tried = new Set<string>();
    const publicQueries = new Set<string>();
    const romanized = mode === "romanized";
    const translation = mode === "translation";
    const endpoint = translation ? "translation" : "lyrics";
    const deadline = Date.now() + 15000;
    let temporary = false;
    let failures = 0;
    const localLink = signed && saved?.manual ? saved : undefined;
    const direct = localLink?.id ? { id: String(localLink.id) } : localLink?.url ? { url: localLink.url } : undefined;
    const attempts: (Query | { id: string } | { url: string })[] = direct ? [direct] : candidates;
    let checkedMiss = !!preflight && !linked;
    while (attempts.length) {
      const attempt = attempts.shift()!;
      const query = new URLSearchParams(attempt);
      if (useIsrc && isrc && !direct) query.set("isrc", isrc);
      if (romanized) query.set("romanized", "1");
      if (tried.has(query.toString())) continue;
      if (Date.now() >= deadline) throw new TemporaryGeniusError("Genius lookup timed out.");
      tried.add(query.toString());
      let response = signed ? await lyssnaAccountRequest(`/v1/genius/${endpoint}?${query}`).catch(ignoreFailure) : undefined;
      if (response?.status === 429 || response?.status === 503) throw new GeniusLookupError("Genius is busy. Try again later.");
      if (shared && !direct && response?.status === 404) {
        // A missing search result and an explicit "no page" share a 404.
        if (useIsrc && !checkedMiss) {
          const match = await stored();
          if (match?.genius_id === null) throw new GeniusLookupError(noPage);
          if (conflicts(match)) {
            useIsrc = false;
            attempts.unshift(attempt);
          } else if (match) break;
          checkedMiss = true;
        }
        continue;
      }
      if (shared || direct) await checkResponse(response);
      if (!response?.ok && !translation && "title" in attempt) {
        const url = publicLookup(attempt, romanized);
        if (publicQueries.has(url.href)) continue;
        publicQueries.add(url.href);
        response = await fetch(url, {
          credentials: "omit", signal: AbortSignal.timeout(Math.max(1, Math.min(12000, deadline - Date.now()))),
        });
      }
      if (response?.status === 429) throw new GeniusLookupError("Genius rate limit reached.");
      if (!response?.ok) {
        if (!response || response.status >= 500) {
          temporary = true;
          if (++failures < 2) continue;
          break;
        }
        if (response?.status === 404 || response?.status === 400) continue;
        break;
      }
      const answer: Answer = await response.json();
      if (!translation && !answer.text?.trim()) continue;
      if (!direct && !romanized && otherVersion(first.title, answer.song)) {
        if (!useIsrc) continue;
        const match = await stored();
        if (match?.genius_id === null) throw new GeniusLookupError(noPage);
        if (!match || match.source === "search") {
          // A cached automatic ISRC hit overrides every artist query. Retry
          // without that hint, leaving the shared mapping untouched.
          useIsrc = false;
          attempts.unshift(attempt);
          continue;
        }
      }
      if (start !== revision) throw new GeniusLookupError("Genius link changed. Try again.");
      if (!shared && !romanized && !direct && "title" in attempt) {
        try { save({ ...attempt, id: answer.song?.id, url: answer.song?.url }); }
        catch { /* The current import can still proceed. */ }
      }
      learnVoiceColors(answer.voice_colors);
      return answer;
    }
    if (temporary) throw new TemporaryGeniusError("Genius lyrics unavailable");
    throw new Error("Genius lyrics missing");
  }
  return { inspect, update, browserUrl, lookup };
}
