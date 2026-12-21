import type { Track } from "./types";
import { hasLyssnaSession, lyssnaAccountRequest } from "../lyssna-account";
import { learnVoiceColors, type VoiceColorAnswer } from "./voice-suggestions";

type Query = { title: string; artist: string };
type Match = Partial<Query> & { id?: number; url?: string; manual?: boolean };
type Answer = { text?: string; song?: Match; voice_colors?: VoiceColorAnswer;
  original?: string; english?: string; reason?: string };
type Mode = "lyrics" | "translation" | "romanized";
export class TemporaryGeniusError extends Error {}
export class GeniusLookupError extends Error {}

const slug = (value: string) => value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

function page(input: string) {
  try {
    const url = new URL(input);
    if (!/^(?:www\.)?genius\.com$/i.test(url.hostname) || !/^https?:$/.test(url.protocol) ||
        !/^\/[^/]+-lyrics\/?$/i.test(url.pathname)) return;
    return "https://genius.com" + url.pathname.replace(/\/$/, "");
  } catch { return; }
}

function queries(track: Track, link?: string): Query[] {
  // Only remove trailing soundtrack credits. Parenthetical subtitles identify the song.
  const suffix = /\s*(?:[([]|[-–—]\s*)\s*from\s+(?:(?:the\s+)?(?:series|film|movie|show|soundtrack|motion picture)\b|["“])[^)\]]*[)\]]?\s*$/i;
  const title = track.name.replace(suffix, "").trim() || track.name;
  const credit = track.name.slice(title.length).toLowerCase();
  const artists = [...new Set(track.artists.map(a => a.name.trim()).filter(Boolean))];
  if (!artists.length) artists.push("");
  const path = link ? slug(decodeURIComponent(new URL(link).pathname).replace(/-lyrics$/i, "")) : "";
  const rank = (name: string) => path.startsWith(slug(name) + "-") ? -1 : credit.includes(name.toLowerCase()) ? 1 : 0;
  artists.sort((a, b) => rank(a) - rank(b));
  const choices = artists.map(artist => ({ title, artist }));
  // A pasted link can have a different title on Genius. Prefer its spelling when
  // the artist prefix is unambiguous, then verify the returned page before use.
  if (path && path.endsWith("-" + slug(title))) {
    const credit = path.slice(0, -slug(title).length - 1);
    if (!artists.some(name => credit.startsWith(slug(name)))) {
      choices.unshift({ title, artist: credit.split("-and-")[0].replaceAll("-", " ") });
    }
  } else if (path) {
    const artist = artists.find(name => path.startsWith(slug(name) + "-"));
    if (artist) choices.unshift({ artist, title: path.slice(slug(artist).length + 1).replaceAll("-", " ") });
  }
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
  function read(): Match | undefined {
    try { return JSON.parse(localStorage.getItem(key) || "null") ?? undefined; }
    catch { return; }
  }
  function save(match?: Match) {
    if (match) localStorage.setItem(key, JSON.stringify(match));
    else localStorage.removeItem(key);
  }
  function link(input: string) {
    const value = input.trim();
    const id = /^(?:https?:\/\/(?:www\.)?genius\.com\/songs\/)?([1-9]\d{0,14})\/?$/i.exec(value)?.[1];
    const url = page(value);
    if (!id && !url) throw new Error("Paste a Genius lyrics URL or numeric song ID.");
    if (url) {
      try { decodeURIComponent(url); } catch { throw new Error("Invalid Genius URL."); }
    }
    save({ manual: true, url, id: id ? Number(id) : undefined });
  }
  function browserUrl() {
    const saved = read();
    const url = saved?.url && page(saved.url);
    if (url) return url;
    if (saved?.id) return "https://genius.com/songs/" + saved.id;
    const lookup = publicLookup(saved?.title && saved.artist ? { title: saved.title, artist: saved.artist } : queries(track)[0]);
    lookup.searchParams.set("open", "1");
    return lookup.href;
  }

  async function lookup(mode: Mode): Promise<Answer> {
    const saved = read();
    const signed = hasLyssnaSession();
    if ((saved?.manual || mode === "translation") && !signed) throw new GeniusLookupError("Sign in to Lyssna to use this Genius link.");
    const manual = saved?.manual;
    const expected = manual && saved.url ? page(saved.url) : undefined;
    if (expected && !saved?.id && mode !== "lyrics") {
      await lookup("lyrics");
      if (!read()?.id) throw new GeniusLookupError("Could not verify the linked Genius song.");
      return lookup(mode);
    }
    const candidates = queries(track, expected);
    if (saved?.title && saved.artist) candidates.unshift({ title: saved.title, artist: saved.artist });
    const tried = new Set<string>();
    const publicQueries = new Set<string>();
    const romanized = mode === "romanized";
    const translation = mode === "translation";
    const endpoint = translation ? "translation" : "lyrics";
    const deadline = Date.now() + 15000;
    let temporary = false;
    let failures = 0;
    const attempts = saved?.id && signed ? [{ id: saved.id }, ...(manual ? [] : candidates)] : candidates;
    for (const attempt of attempts) {
      const query = new URLSearchParams("id" in attempt ? { id: String(attempt.id) } : attempt);
      if (romanized) query.set("romanized", "1");
      if (tried.has(query.toString())) continue;
      if (Date.now() >= deadline) throw new TemporaryGeniusError("Genius lookup timed out.");
      tried.add(query.toString());
      let response = signed ? await lyssnaAccountRequest(`/v1/genius/${endpoint}?${query}`).catch(() => undefined) : undefined;
      if (response?.status === 429 || response?.status === 503) throw new GeniusLookupError("Genius is busy. Try again later.");
      if (!response?.ok && !manual && !translation && "title" in attempt) {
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
        if (response?.status === 404 || response?.status === 400 || "id" in attempt) continue;
        break;
      }
      const answer: Answer = await response.json();
      if (!translation && !answer.text?.trim()) continue;
      const url = answer.song?.url && page(answer.song.url);
      if (expected && !romanized && url?.toLowerCase() !== expected.toLowerCase()) continue;
      // A late lookup must never apply lyrics from a link that was replaced.
      const latest = read();
      if ((manual || latest?.manual) && JSON.stringify(latest) !== JSON.stringify(saved))
        throw new GeniusLookupError("Genius link changed. Try again.");
      if (!romanized && (answer.song?.id || !saved?.id) && JSON.stringify(latest) === JSON.stringify(saved)) {
        const match = { ...("title" in attempt ? attempt : saved), id: answer.song?.id, url, manual };
        try { save(match); } catch { /* The current import can still proceed. */ }
      }
      learnVoiceColors(answer.voice_colors);
      return answer;
    }
    if (temporary) throw new TemporaryGeniusError("Genius lyrics unavailable");
    if (manual) throw new GeniusLookupError("Could not verify the linked page. Try its Genius song ID.");
    throw new Error("Genius lyrics missing");
  }
  return { read, link, clear: () => save(), browserUrl, lookup };
}
