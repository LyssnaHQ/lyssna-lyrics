import type { Host, Track } from "./host";
import { enabledSources, readLyricsSelection, songLyricSource } from "./lyric-sources";
import { vocalGap } from "./lyssna/lyric-motion";
import { within } from "./remote-lyrics";
import type { Settings } from "./settings";
import { spotifySongKey } from "./spotify-song";
import { spotifyTrackMetadata } from "./spotify-track-metadata";
import { wrappedStorySong, type WrappedSong, type WrappedStory } from "./wrapped-data";

type Selection = Awaited<ReturnType<typeof readLyricsSelection>>;
type Options = NonNullable<Parameters<typeof readLyricsSelection>[4]>;
type CacheEntry = { selection?: Selection; expires: number; pending: Promise<Selection | undefined> };
export type WrappedLyricCache = Map<string, CacheEntry>;
const preloadLifetimeMs = 5 * 60_000;
const lyricCueWaitMs = 450;

function selectionKey(track: Track, duration: number, sources: ReturnType<typeof enabledSources>, options: Options) {
  return JSON.stringify([track.id, duration, sources, options.preferred, options.preferAppleWordSync, options.displayUncurated]);
}

export function preparedWrappedLyrics(
  cache: WrappedLyricCache, track: Track, duration: number, sources: ReturnType<typeof enabledSources>, options: Options,
) {
  const entry = cache.get(selectionKey(track, duration, sources, options));
  if (entry && entry.expires > Date.now()) return entry.selection;
}

export function wrappedLyricTrack(song: WrappedSong): Track | null {
  const id = spotifySongKey(song.uri);
  return id ? { id, title: song.title, artists: song.artists, cover: song.image ?? "" } : null;
}

export async function wrappedTrackDuration(id: string, fallback = 0) {
  const duration = (await spotifyTrackMetadata(id).catch(() => undefined))?.duration_ms;
  return typeof duration === "number" && Number.isFinite(duration) && duration > 0 ? duration : fallback;
}

function loadWrappedLyrics(host: Host, track: Track, duration: number, settings: Settings, cache: WrappedLyricCache) {
  const sources = enabledSources(settings);
  const preferred = songLyricSource(track);
  if (!sources.length && !preferred) return;
  const options = {
    preferred, preferAppleWordSync: settings.lyrics_prefer_apple_word_sync, forCaptions: true,
    displayUncurated: settings.lyrics_display_uncurated,
  };
  const key = selectionKey(track, duration, sources, options);
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.pending;
  const entry: CacheEntry = {
    expires: Date.now() + preloadLifetimeMs,
    pending: readLyricsSelection(track, duration, sources, host, options).catch(() => undefined).then(selection => {
      if (selection?.lyrics) entry.selection = selection;
      else if (cache.get(key) === entry) cache.delete(key);
      return entry.selection;
    }),
  };
  cache.set(key, entry);
  if (cache.size > 128) cache.delete(cache.keys().next().value!);
  return entry.pending;
}

export async function wrappedLyricStart(host: Host, song: WrappedSong, duration: number, position: number,
  settings: Settings, cache: WrappedLyricCache) {
  const track = wrappedLyricTrack(song);
  if (!track) return position;
  const lyrics = (await within(loadWrappedLyrics(host, track, duration, settings, cache), lyricCueWaitMs))?.lyrics;
  if (!lyrics?.synced || lyrics.instrumental || lyrics.estimated_lines) return position;
  const lines = lyrics.lines.filter(line => Number.isFinite(line.start_ms) && line.start_ms >= 0 &&
    line.start_ms <= duration - 1000 && /[\p{L}\p{N}]/u.test(line.text)).sort((a, b) => a.start_ms - b.start_ms);
  const gap = vocalGap(lines, position);
  if (gap) return gap.end;

  // Line-synced sources often hold a line until the next line, even across an interlude.
  const previous = lines.findLast(line => line.start_ms <= position);
  const next = lines.find(line => line.start_ms > position);
  if (previous && next && (!previous.words.length || lyrics.estimated_words) &&
    previous.end_ms === next.start_ms && position - previous.start_ms >= 8000) return next.start_ms;
  return position;
}

export async function preloadWrappedLyrics(
  host: Host, stories: WrappedStory[], settings: Settings, cache: WrappedLyricCache, signal: AbortSignal,
) {
  const sources = enabledSources(settings);
  const tracks = new Map<string, Track>();
  function add(song?: WrappedSong) {
    const track = song && wrappedLyricTrack(song);
    if (track && !tracks.has(track.id)) tracks.set(track.id, track);
  }
  for (const story of stories) add(wrappedStorySong(story));
  for (const story of stories) for (const song of story.songs) add(song);

  for (const track of tracks.values()) {
    if (signal.aborted) return;
    if (!sources.length && !songLyricSource(track)) continue;
    const duration = await wrappedTrackDuration(track.id);
    if (signal.aborted) return;
    await loadWrappedLyrics(host, track, duration, settings, cache);
    if (!signal.aborted) await new Promise<void>(resolve => window.setTimeout(resolve, 120));
  }
}
