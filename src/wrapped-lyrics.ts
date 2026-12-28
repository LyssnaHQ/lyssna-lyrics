import { sortByStart } from "./timeline";
import { isNumber } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { setBounded } from "./bounded-cache";
import type { Host, Track } from "./host";
import { enabledSources, readLyricsSelection, songLyricSource } from "./lyric-sources";
import { vocalGap } from "./lyssna/lyric-motion";
import { within } from "./request-timeout";
import type { Settings } from "./settings";
import { spotifySongKey } from "./spotify-song";
import { spotifyTrackMetadata } from "./spotify-track-metadata";
import { displayLyrics } from "./word-sync";
import type { WrappedSong } from "./wrapped-data";

type Selection = Awaited<ReturnType<typeof readLyricsSelection>>;
type Options = NonNullable<Parameters<typeof readLyricsSelection>[4]>;
type CacheEntry = { expires: number; pending: Promise<Selection | undefined> };
export type WrappedLyricCache = ReturnType<typeof createWrappedLyricCache>;
const preloadLifetimeMs = 5 * 60_000;

function selectionKey(track: Track, duration: number, sources: ReturnType<typeof enabledSources>, options: Options) {
  return JSON.stringify([track.id, Math.round(duration / 10), sources, options.preferred, options.appleSyncPreference,
    options.displayUncurated, options.allowLrcRedAi]);
}

function wrappedLyricTrack(song: WrappedSong): Track | null {
  const id = spotifySongKey(song.uri);
  return id ? { id, title: song.title, artists: song.artists, cover: song.image ?? "" } : null;
}

export async function wrappedTrackDuration(id: string, fallback = 0) {
  const duration = (await spotifyTrackMetadata(id).catch(ignoreFailure))?.duration_ms;
  return isNumber(duration) && Number.isFinite(duration) && duration > 0 ? duration : fallback;
}

// Keep one selection cache per Wrapped session. The shared lyrics hook
// reads it through this object without importing the recap code at startup.
export function createWrappedLyricCache(host: Host) {
  const cache = new Map<string, CacheEntry>();

  function prepared(track: Track, duration: number, sources: ReturnType<typeof enabledSources>, options: Options) {
    const entry = cache.get(selectionKey(track, duration, sources, options));
    if (entry && entry.expires > Date.now()) return within(entry.pending, 1200);
  }

  function load(track: Track, duration: number, settings: Settings) {
    const sources = enabledSources(settings);
    const preferred = songLyricSource(track);
    if (!sources.length && !preferred) return;
    const options = {
      preferred, appleSyncPreference: settings.lyrics_apple_sync_preference, forCaptions: true,
      displayUncurated: settings.lyrics_display_uncurated,
      allowLrcRedAi: settings.lrcred_allow_ai_syncs,
    };
    const key = selectionKey(track, duration, sources, options);
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return cached.pending;
    const entry: CacheEntry = {
      expires: Date.now() + preloadLifetimeMs,
      pending: readLyricsSelection(track, duration, sources, host, options).catch(ignoreFailure).then(selection => {
        entry.expires = Date.now() + (selection?.lyrics ? preloadLifetimeMs : 30_000);
        return selection;
      }),
    };
    return setBounded(cache, key, entry, 128).pending;
  }

  async function prepareCue(song: WrappedSong, duration: number, settings: Settings) {
    const track = wrappedLyricTrack(song);
    if (!track) return;
    const lyrics = (await load(track, duration, settings))?.lyrics;
    if (!lyrics?.synced || lyrics.instrumental || lyrics.estimated_lines) return;

    // Estimate the sung end of line-synced lyrics that extend through an interlude.
    const timed = displayLyrics(lyrics, true, duration) ?? lyrics;
    const lastStart = duration > 0 ? duration - 1000 : Infinity;
    const lines = sortByStart(timed.lines.filter(line => Number.isFinite(line.start_ms) && line.start_ms >= 0 &&
      line.start_ms <= lastStart && /[\p{L}\p{N}]/u.test(line.text) &&
      !/^\s*[[(]\s*(?:instrumental(?: break)?|interlude|music)\s*[)\]]\s*$/i.test(line.text)));
    return (position: number) => {
      const gap = vocalGap(lines, position);
      if (!gap) return position;
      const following = lines.find(line => !line.background && line.start_ms > gap.end);
      return following?.start_ms ?? gap.end;
    };
  }

  async function preload(song: WrappedSong, settings: Settings, signal: AbortSignal) {
    const track = wrappedLyricTrack(song);
    if (!track || signal.aborted || (!enabledSources(settings).length && !songLyricSource(track))) return;
    const duration = await wrappedTrackDuration(track.id);
    if (!signal.aborted) await load(track, duration, settings);
  }

  return { prepared, prepareCue, preload, duration: wrappedTrackDuration, clear: () => cache.clear() };
}
