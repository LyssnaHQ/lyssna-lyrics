import { setBounded } from "./bounded-cache";
import type { Track } from "./host";
import { retryAfterMs } from "./retry-after";

type AppleSong = { trackId: number; trackName: string; artistName: string; trackTimeMillis: number };
type Candidate = {
  id: number;
  duration: number;
  rawTitle: string;
  rawArtist: string;
  title?: string;
  artist?: string;
};

function normalized(text?: string) {
  return text?.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() ?? "";
}

// A query can be split into title and artist in more than one way. Keep all
// candidates and release each original string when its search key is ready.
function closestSong(results: Candidate[], title: string, artist: string, duration: number) {
  let id: number | null = null;
  let closest = Infinity;
  const phrase = ` ${artist} `;
  for (const song of results) {
    if (song.title === undefined) {
      song.title = normalized(song.rawTitle);
      song.rawTitle = "";
    }
    if (song.title !== title) continue;
    if (song.artist === undefined) {
      song.artist = ` ${normalized(song.rawArtist)} `;
      song.rawArtist = "";
    }
    if (!song.artist.includes(phrase)) continue;
    const distance = Math.abs(song.duration - duration);
    // On ties, keep the first result in the original order.
    if (distance <= 2_000 && distance < closest) {
      closest = distance;
      id = song.id;
    }
  }
  return id;
}

export function createAppleSongSearch(cacheLimit: number) {
  const cache = new Map<string, { expires: number; result: Promise<Candidate[] | undefined> }>();
  let retryAt = 0;

  async function load(query: string) {
    try {
      const url = new URL(`https://itunes.apple.com/search?${query}&media=music&entity=song&limit=10`);
      const response = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(4_000) });
      if (response.status === 429 || response.status === 503) {
        const wait = retryAfterMs(response.headers.get("Retry-After")) ?? 0;
        retryAt = Date.now() + Math.max(5 * 60_000, wait);
      }
      if (!response.ok) return;
      const { results } = await response.json() as { results?: AppleSong[] };
      if (!Array.isArray(results)) return;
      // Discard artwork URLs, album metadata and other unused result fields.
      const songs: Candidate[] = [];
      for (const song of results) {
        if (!Number.isSafeInteger(song?.trackId) || song.trackId <= 0) continue;
        songs.push({
          id: song.trackId, duration: song.trackTimeMillis,
          rawTitle: song.trackName, rawArtist: song.artistName,
          title: undefined, artist: undefined,
        });
      }
      return songs;
    } catch {
      // A rate-limit page without CORS headers reaches the plugin as a fetch failure.
      retryAt = Math.max(retryAt, Date.now() + 5 * 60_000);
    }
  }

  async function search(track: Track, duration: number) {
    const artistName = track.artist || track.artistLinks?.[0]?.name || track.artists;
    const title = normalized(track.title);
    const artist = normalized(artistName);
    if (!title || !artist || !(duration > 0)) return null;

    // Share the search across player, captions and creator. Their durations can differ.
    const query = new URLSearchParams({ term: `${track.title} ${artistName}` }).toString();
    let entry = cache.get(query);
    if (!entry || entry.expires <= Date.now()) {
      if (Date.now() < retryAt) return;
      retryAt = Date.now() + 4_000;
      const request = { expires: Infinity, result: load(query).then(result => {
        request.expires = Date.now() + (result ? 30 : 10) * 60_000;
        return result;
      }) };
      entry = setBounded(cache, query, request, cacheLimit);
    }
    const results = await entry.result;
    return results && closestSong(results, title, artist, duration);
  }

  return { search, clear: () => cache.clear() };
}
