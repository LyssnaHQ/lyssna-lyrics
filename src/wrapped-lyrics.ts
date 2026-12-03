import type { Host, Track } from "./host";
import { enabledSources, readLyricsSelection, songLyricSource } from "./lyric-sources";
import type { Settings } from "./settings";
import { spotifySongKey } from "./spotify-song";
import { spotifyTrackMetadata } from "./spotify-track-metadata";
import { wrappedStorySong, type WrappedSong, type WrappedStory } from "./wrapped-data";

type Selection = Awaited<ReturnType<typeof readLyricsSelection>>;
type Options = NonNullable<Parameters<typeof readLyricsSelection>[4]>;
export type WrappedLyricCache = Map<string, { selection: Selection; expires: number }>;
const preloadLifetimeMs = 5 * 60_000;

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
    const preferred = songLyricSource(track);
    if (!sources.length && !preferred) continue;
    const duration = await wrappedTrackDuration(track.id);
    if (signal.aborted) return;
    const options = {
      preferred, preferAppleWordSync: settings.lyrics_prefer_apple_word_sync, forCaptions: true,
      displayUncurated: settings.lyrics_display_uncurated,
    };
    const key = selectionKey(track, duration, sources, options);
    if ((cache.get(key)?.expires ?? 0) > Date.now()) continue;
    const selection = await readLyricsSelection(track, duration, sources, host, options).catch(() => undefined);
    if (!signal.aborted && selection?.lyrics) {
      cache.set(key, { selection, expires: Date.now() + preloadLifetimeMs });
      if (cache.size > 128) cache.delete(cache.keys().next().value!);
    }
    if (!signal.aborted) await new Promise<void>(resolve => window.setTimeout(resolve, 120));
  }
}
