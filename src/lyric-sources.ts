import { ignoreFailure } from "./ignore-failure";
import { sourceIds, type LyricSource } from "./lyric-lookup-settings";
import { setBounded } from "./bounded-cache";
import { readLocal, writeLocal, removeLocal } from "./local-storage";
import type { Host, LyricHost, RecordingHost, Track } from "./host";
import { diagnosticLoggingEnabled, logDiagnostic } from "./diagnostics";
import { clearTemporaryLyrics, hasActiveLyricImport, readLocalLyrics, lyricsChanged } from "./local-lyrics";
import type { Lyrics } from "./lyssna/types";
import { clearUnisonCache, parseSpotifyLyrics, readLrcLib, readLrcRed, readUnison } from "./remote-lyrics";
import { within } from "./request-timeout";
import type { AppleSyncPreference, Settings } from "./settings";
import { applyRecentApproval, clearLyssnaCache, lyssnaAppleSource, preloadLyssnaTrack, readLyssnaLyrics, readLyssnaSongwriters, readLyssnaTrack, revalidateLyssnaSong, submittedLyricsPreview, type SubmittedRevision } from "./lyssna-provider";
import { localTrackIsrc } from "./local-track-isrc";
import type { SongGimmicks } from "./lyssna-gimmicks";

export const lyricSources = {
  local: { name: "Imported TTML", help: "Lyrics you loaded for the playing song." },
  lyssna: { name: "Lyssna Lyrics", help: "Community lyrics from Lyssna. Receives the Spotify track ID and may check its ISRC." },
  apple: { name: "Apple Music", help: "Finds lyrics through Lyssna by ISRC, or searches Apple by title and artist." },
  unison: { name: "Unison", help: "Community-synced lyrics. Receives available song details, including Spotify track ID, ISRC, title, artist, and length." },
  spotify: { name: "Spotify", help: "Spotify’s lyrics through your signed-in Spotify session." },
  lrcred: { name: "lrc.red", help: "Word-timed lyrics. Receives the song's ISRC." },
  lrclib: { name: "LRCLIB", help: "Open lyrics database. Receives the song title, artist, album and length." },
} satisfies Record<LyricSource, { name: string; help: string }>;

export { sourceIds, type LyricSource };

// Preserve the property-key coercion of the old source metadata lookup
// for values from persisted or imported preferences.
const isLyricSource = (id: string): id is LyricSource => sourceIds.includes(String(id) as LyricSource);
const songSourcePrefix = "lyssna-lyrics.song-source.";
const songSourceKey = (track: Pick<Track, "id">) => songSourcePrefix + track.id;

export function songLyricSource(track: Pick<Track, "id">) {
  try {
    const value = readLocal(songSourceKey(track));
    return value && isLyricSource(value) ? value : undefined;
  } catch { return undefined; }
}

export function setSongLyricSource(track: Track, source?: LyricSource, { revalidate = true } = {}) {
  if (source) writeLocal(songSourceKey(track), source);
  else removeLocal(songSourceKey(track));
  if (revalidate) {
    cache.delete(track.id);
    revalidateLyssnaSong(track.id, track.isrc);
  }
  window.dispatchEvent(new CustomEvent(lyricsChanged, { detail: [track.id] }));
}

export function orderedSources(order: string[]) {
  const sources: LyricSource[] = ["local", "lyssna"];
  for (const id of order) {
    if (isLyricSource(id) && !sources.includes(id)) sources.push(id);
  }
  // A missing Unison entry belongs just after Apple, even if the user
  // moved Apple. Add it there while filling gaps in older saved orders.
  for (const id of sourceIds) {
    if (sources.includes(id)) continue;
    if (id === "unison") sources.splice(sources.indexOf("apple") + 1, 0, id);
    else sources.push(id);
  }
  return sources;
}

type SourceSettings = Pick<Settings, "lyrics_source_order" | "lyrics_sources_disabled">;
export function enabledSources(settings: SourceSettings) {
  return orderedSources(settings.lyrics_source_order).filter(id => !settings.lyrics_sources_disabled.includes(id));
}

// Keep the next song on Lyssna. Third-party fallbacks wait for playback.
export async function preloadQueuedLyrics(track: Pick<Track, "id" | "isrc"> & { duration: number },
  host: Host, settings: SourceSettings & Pick<Settings, "lyrics_display_uncurated">, current: () => boolean) {
  const sources = enabledSources(settings);
  const preferred = songLyricSource(track);
  const first = preferred ?? sources.find(id => id !== "local");
  if (!first || !sources.includes(first) || (first !== "lyssna" && first !== "apple")) return;
  if (!preferred && sources.includes("local") && await readLocalLyrics(track.id, track.duration).catch(ignoreFailure)) return;
  if (current()) await preloadLyssnaTrack(track, host.lookupIsrc, track.duration,
    first === "lyssna" && settings.lyrics_display_uncurated, current);
}

export async function readMissingSongwriters(track: Track, duration: number, lyrics: Lyrics, host: Host, appleEnabled: boolean) {
  if (lyrics.lyssna?.songId) {
    const writers = await readLyssnaSongwriters(lyrics.lyssna.songId);
    if (writers.length) return writers;
  }
  if (appleEnabled && !lyrics.source.startsWith("Apple Music")) {
    const apple = await readLyrics(track, duration, ["apple"], host, { creditsOnly: true });
    if (apple?.songwriters?.length) return apple.songwriters;
  }
  return host.lookupSongwriters(track.id);
}

const remoteReaders = { lrcred: readLrcRed, lrclib: readLrcLib, unison: readUnison };
type Cached = { expires: number; value: Promise<Lyrics | undefined> };
const cache = new Map<string, Map<string, Cached>>();
let expiryTimer: number | undefined;
let expiryAt = Infinity;

export function clearSourceCache() {
  window.clearTimeout(expiryTimer);
  expiryTimer = undefined;
  expiryAt = Infinity;
  cache.clear();
  clearUnisonCache();
}

// One timer for all sources. A settled promise owns the full song even
// after its freshness window ends, including when playback has stopped.
function scheduleExpiry(at: number) {
  if (at >= expiryAt) return;
  window.clearTimeout(expiryTimer);
  expiryAt = at;
  expiryTimer = window.setTimeout(expireSources, Math.max(0, at - Date.now()));
}

function expireSources() {
  expiryTimer = undefined;
  expiryAt = Infinity;
  const now = Date.now();
  let next = Infinity;
  for (const [trackId, entries] of cache) {
    for (const [id, entry] of entries) {
      if (entry.expires <= now) entries.delete(id);
      else next = Math.min(next, entry.expires);
    }
    if (!entries.size) cache.delete(trackId);
  }
  scheduleExpiry(next);
}

export function refreshLyrics(track?: Track, action: Settings["lyrics_cache_action"] = "reload") {
  const trackId = track?.id;
  clearTemporaryLyrics(action === "all" ? undefined : trackId);
  if (action === "all") {
    clearSourceCache();
    clearLyssnaCache();
    try {
      for (let index = localStorage.length - 1; index >= 0; index--) {
        const key = localStorage.key(index);
        if (key?.startsWith(songSourcePrefix)) removeLocal(key);
      }
    } catch { /* The lyric cache can still be cleared without local storage. */ }
  }
  else if (trackId) {
    if (action === "song") cache.delete(trackId);
    else for (const entry of cache.get(trackId)?.values() ?? []) entry.expires = 0;
  }
  if (track) revalidateLyssnaSong(track.id, track.isrc);
  window.dispatchEvent(trackId && action !== "all" ? new CustomEvent(lyricsChanged, { detail: [trackId] }) : new Event(lyricsChanged));
}

export function refreshSubmittedLyrics(track: Pick<Track, "id" | "isrc">, submitted?: SubmittedRevision) {
  if (!submitted?.pending) {
    try { removeLocal(songSourceKey(track)); }
    catch { /* Still revalidate the published sync without local storage. */ }
    clearTemporaryLyrics(track.id);
  }
  revalidateLyssnaSong(track.id, track.isrc, submitted);
  window.dispatchEvent(new CustomEvent(lyricsChanged, { detail: [track.id] }));
}

function readCached(trackId: string, id: string, reader: () => Promise<Lyrics | null | undefined>, missMs: number, hitMs = 60_000) {
  let entries = cache.get(trackId);
  if (!entries) {
    entries = new Map();
    setBounded(cache, trackId, entries, 100);
  }
  const cached = entries.get(id);
  if (cached && cached.expires > Date.now()) return cached.value;
  const entry: Cached = {
    expires: Infinity,
    value: reader().catch(ignoreFailure).then((lyrics) => {
      // Only a confirmed miss (Unison 404) gets the longer negative cache.
      entry.expires = Date.now() + (lyrics === null ? 5 * 60_000 : lyrics ? hitMs : missMs);
      if (cache.get(trackId)?.get(id) === entry) scheduleExpiry(entry.expires);
      return lyrics ?? undefined;
    }),
  };
  entries.set(id, entry);
  return entry.value;
}

function hasWordTiming(lyrics: Lyrics) {
  return lyrics.synced && (lyrics.timing_kind === undefined || lyrics.timing_kind === "word") &&
    lyrics.lines.some(line => line.words.some(word => word.end_ms > word.start_ms));
}

function timingRank(lyrics: Lyrics) {
  if (lyrics.instrumental) return 0;
  if (!lyrics.synced || lyrics.estimated_lines) return 1;
  return !lyrics.estimated_words && hasWordTiming(lyrics) ? 3 : 2;
}

type ReadOptions = { preferred?: LyricSource; onUnavailable?: () => void; previousLyrics?: Lyrics; appleSyncPreference?: AppleSyncPreference;
  forCaptions?: boolean; timedOnly?: boolean; forCreator?: boolean; allowLrcRedAi?: boolean; creditsOnly?: boolean };
export type SyncVersions = { apple: Lyrics; lyssna: Lyrics };
type LyricsSelection = { lyrics?: Lyrics; syncVersions?: SyncVersions };

export async function readLyrics(track: Track, duration: number, sources: LyricSource[], host: Host, options?: ReadOptions) {
  return (await readLyricsSelection(track, duration, sources, host, options)).lyrics;
}

type SelectionOptions = ReadOptions & {
  displayUncurated?: boolean;
  onProvisionalLyrics?: (lyrics: Lyrics, submitted?: boolean) => void;
  onGimmicks?: (gimmicks: SongGimmicks) => void;
  isCurrent?: () => boolean;
};

export function readLyricsSelection(track: Track, duration: number, sources: LyricSource[], host: LyricHost, options?: SelectionOptions) {
  return readRecordingLyrics(track, duration, sources, host, options,
    track.local ? () => localTrackIsrc(track, duration, host) : undefined);
}

export async function readRecordingLyrics(track: Track, duration: number, sources: LyricSource[], host: RecordingHost, {
  preferred, onUnavailable, previousLyrics, appleSyncPreference, forCaptions, timedOnly = forCaptions, forCreator, allowLrcRedAi = false,
  displayUncurated, onProvisionalLyrics, onGimmicks, isCurrent = () => true, creditsOnly,
}: SelectionOptions = {}, resolveLocal?: () => Promise<string | undefined>): Promise<LyricsSelection> {
  const available = (id: LyricSource) => (!track.local || id !== "spotify") && (!forCreator || id !== "unison");
  sources = sources.filter(available);
  const trace = diagnosticLoggingEnabled() && !!onUnavailable;
  if (trace) logDiagnostic?.("lyrics", "source-order", { order: sources.join(","), preferred, appleSyncPreference, allowLrcRedAi });
  // Reuse a displayed sync only on a transient failure. A confirmed miss
  // (null) must still remove it, and superior candidates can still win.
  function unavailable(id: "apple" | "lyssna") {
    onUnavailable?.();
    const keep = previousLyrics?.source === (id === "apple" ? lyssnaAppleSource : "Lyssna");
    if (trace) logDiagnostic?.("lyrics", "source-unavailable", { id, keep });
    return keep ? previousLyrics : undefined;
  }
  let isrcLookup: Promise<string | undefined> | undefined;
  const lookupIsrc: Host["lookupIsrc"] = (id, known) => isrcLookup ??= resolveLocal ? resolveLocal() : host.lookupIsrc(id, known);
  const appleEnabled = sources.includes("apple");
  const preferApple = appleSyncPreference === "apple";
  const compareSources = appleEnabled && sources.includes("lyssna") &&
    (preferApple || (appleSyncPreference === "community" && !forCaptions && !forCreator));
  let hasCommunityGimmicks = false;
  let appleGimmicks: SongGimmicks | undefined;
  const reportCommunity = onGimmicks && ((gimmicks: SongGimmicks) => {
    hasCommunityGimmicks = true;
    onGimmicks(gimmicks);
  });
  let trackLookup: ReturnType<typeof readLyssnaTrack> | undefined;
  const readTrack = (): ReturnType<typeof readLyssnaTrack> =>
    trackLookup ??= readLyssnaTrack(track, lookupIsrc, duration, reportCommunity).catch(() => ({}));
  let lyssnaLookup: Promise<Lyrics | null | undefined> | undefined;
  const readCommunity = () => lyssnaLookup ??= (async () => {
    if (onProvisionalLyrics && !forCaptions && (!preferred || preferred === "lyssna")) {
      const submitted = submittedLyricsPreview(track.id, !!displayUncurated);
      if (submitted) {
        const latest = await submitted;
        if (latest && isCurrent() && !done) onProvisionalLyrics(latest, true);
      }
    }
    // The two routes share the ISRC lookup. Start them together, but apply
    // the uncurated song's overrides last regardless of network order.
    let overrides: SongGimmicks | undefined;
    const uncurated = displayUncurated && readLyssnaLyrics(track, lookupIsrc, "lyssna", duration, {
      onGimmicks: onGimmicks && (gimmicks => { overrides = gimmicks; }), uncurated: true,
    }).catch(ignoreFailure);
    const { community: result } = await readTrack();
    const community = result === undefined ? unavailable("lyssna") : result;
    if (!uncurated) {
      const published = community && applyRecentApproval(community);
      return published?.lyssna?.pending ? null : published;
    }
    if (community?.lyssna?.pending) return applyRecentApproval(community);
    if (community && !preferred && !forCaptions) preview(community);
    const open = await uncurated;
    if (overrides) reportCommunity?.(overrides);
    // The uncurated endpoint also returns the published song when no draft
    // exists. That copy can be a revision behind the curated endpoint.
    if (community?.lyssna && open?.lyssna?.songId === community.lyssna.songId &&
        (!open.lyssna.pending || open.lyssna.revisionId === community.lyssna.revisionId))
      return community;
    return open ? applyRecentApproval(open) : community;
  })();
  let appleLookup: Promise<Lyrics | null | undefined> | undefined;
  const readApple = () => appleLookup ??= (async () => {
    const { apple, appleHint } = await readTrack();
    if (apple || !isCurrent()) return apple;
    // Availability describes the other sync. Fetch its file only when needed.
    const lyrics = await readLyssnaLyrics(track, lookupIsrc, "apple_music", duration, {
      appleHint,
      allowSearch: () => !creditsOnly && isCurrent(),
      onGimmicks: onGimmicks && (gimmicks => { appleGimmicks = gimmicks; }),
    }).catch(ignoreFailure);
    return lyrics === undefined ? unavailable("apple") : lyrics;
  })();
  async function fromSource(id: LyricSource): Promise<Lyrics | undefined> {
    if (id === "local") {
      return readLocalLyrics(track.id, duration).catch(ignoreFailure);
    } else if (id === "lyssna") {
      return (await readCommunity()) ?? undefined;
    } else if (id === "apple") {
      return (await readApple()) ?? undefined;
    } else if (id === "spotify") {
      return readCached(track.id, "spotify", async () =>
        parseSpotifyLyrics(await within(host.spotifyLyrics(track.id), 7000), duration), 5 * 60_000, 5 * 60_000);
    } else {
      const sourceTrack = id === "lrcred" && !track.isrc
        ? { ...track, isrc: await lookupIsrc(track.id, track.isrc).catch(ignoreFailure) } : track;
      if (id === "lrcred" && !sourceTrack.isrc) return;
      const key = id === "lrcred" ? `lrcred:${sourceTrack.isrc}` : id;
      const lyrics = await readCached(track.id, key, () => remoteReaders[id](sourceTrack, duration, AbortSignal.timeout(7_000)), 30_000);
      return id === "lrcred" && lyrics?.timing_by_model && !allowLrcRedAi ? undefined : lyrics;
    }
  }

  async function select(lyrics: Lyrics, id: LyricSource, selected = false): Promise<LyricsSelection> {
    if (!compareSources || (id !== "lyssna" && id !== "apple") || lyrics.instrumental) return { lyrics };
    if (id === "apple" && (lyrics.source !== lyssnaAppleSource || !hasWordTiming(lyrics))) return { lyrics };
    const availability = lyrics.available?.apple_music;
    // A known Apple result without word timing can't be offered in the footer.
    if (id === "lyssna" && ((availability != null && availability !== "word") || !lyrics.lyssna?.revisionId ||
      (!preferApple && !lyrics.synced))) return { lyrics };
    if (lyrics.synced && !lyrics.estimated_lines) preview(lyrics);
    else onProvisionalLyrics?.(lyrics);
    const lyssna = id === "lyssna" ? lyrics : await readCommunity();
    if (!lyssna?.lyssna?.revisionId || lyssna.instrumental) return { lyrics };
    const apple = id === "apple" ? lyrics : await readApple();
    if (!apple || apple.source !== lyssnaAppleSource || !hasWordTiming(apple) || apple.instrumental) return { lyrics };
    return {
      lyrics: preferApple && !selected && timingRank(apple) >= timingRank(lyrics) ? apple : lyrics,
      syncVersions: lyssna.synced ? { apple, lyssna } : undefined,
    };
  }

  const started = new Map<LyricSource, Promise<Lyrics | undefined>>();
  let inFlight = 0;
  function start(id: LyricSource) {
    let pending = started.get(id);
    if (!pending) {
      inFlight++;
      pending = fromSource(id).catch(ignoreFailure).finally(() => { inFlight--; });
      if (trace) {
        const since = performance.now();
        void pending.then(lyrics => {
          if (isCurrent() && !done) logDiagnostic?.("lyrics", "source-result", {
            id, rank: lyrics ? timingRank(lyrics) : -1, elapsedMs: Math.round(performance.now() - since),
          });
        });
      }
      started.set(id, pending);
    }
    return pending;
  }
  let done = false;
  let previewRank = 0;
  function preview(lyrics?: Lyrics, knownRank?: number) {
    if (!lyrics || done || !isCurrent() || !onProvisionalLyrics) return;
    const rank = knownRank ?? timingRank(lyrics);
    if (rank < 2 || rank <= previewRank) return;
    previewRank = rank;
    onProvisionalLyrics(lyrics);
  }

  try {
    const manual = !forCreator && preferred && available(preferred) ? preferred : undefined;
    const order = forCreator && preferred && sources.includes(preferred)
      ? [preferred, ...sources.filter(id => id !== preferred)] : sources;
    let fallback: Lyrics | undefined;
    let fallbackRank = -1;
    if (manual) {
      const lyrics = await start(manual);
      if (!isCurrent()) return {};
      if (lyrics) {
        if (!timedOnly || lyrics.synced || lyrics.instrumental) return await select(lyrics, manual, true);
        fallback = lyrics;
        fallbackRank = timingRank(lyrics);
      }
    }
    const activeImport = !forCreator && manual !== "local" && sources.includes("local") && hasActiveLyricImport(track.id);
    const automatic = manual ? order.filter(id => id !== manual) : order;
    // Speculative requests may finish first. Hold their previews until the
    // full Lyssna lookup (including uncurated lyrics) has been considered.
    let waitingForLyssna = automatic.includes("lyssna");
    let heldPreview: Lyrics | undefined;
    function previewFallback(lyrics?: Lyrics, rank?: number) {
      if (!waitingForLyssna) return preview(lyrics, rank);
      if (lyrics && (!heldPreview || timingRank(lyrics) > timingRank(heldPreview))) heldPreview = lyrics;
    }
    for (const [index, id] of automatic.entries()) {
      if (!isCurrent()) return {};
      // Give fast hits a head start. While Lyssna or Apple is pending, only
      // check Spotify, which already knows the track. Once in the fallback
      // list, overlap one independent provider at a time. Consume all results
      // in configured order, regardless of which request finished first.
      let timer: number | undefined;
      if (onProvisionalLyrics && !forCaptions && !forCreator && id !== "local") {
        const next = id === "lyssna" || id === "apple"
          ? (automatic.includes("spotify") && previewRank < 2 ? "spotify" : undefined)
          : automatic.slice(index + 1).find(source =>
            source !== "lyssna" && source !== "apple" && source !== "local" && !started.has(source));
        if (next && !started.has(next)) {
          timer = window.setTimeout(() => {
            if (isCurrent() && inFlight < 2 && previewRank < 3 && (next !== "spotify" || previewRank < 2))
              void start(next).then(previewFallback);
          }, 200);
        }
      }
      const lyrics = await start(id);
      if (timer !== undefined) window.clearTimeout(timer);
      if (!isCurrent()) return {};
      if (id === "local" && lyrics && activeImport && (!timedOnly || lyrics.synced)) return { lyrics };
      const rank = lyrics ? timingRank(lyrics) : -1;
      if (id === "lyssna") {
        // Only a word sync wins outright. Keep previews blocked while
        // select checks the Apple preference for that sync.
        if (lyrics?.instrumental && !forCreator) return { lyrics };
        if (lyrics && !forCreator && rank === 3) return await select(lyrics, id);
        waitingForLyssna = false;
        if (rank < 2) preview(heldPreview);
        heldPreview = undefined;
      }
      if (!lyrics) continue;
      if (forCreator && (lyrics.instrumental || !lyrics.lines.length)) continue;
      if (rank === 3) return await select(lyrics, id, id === preferred);
      if (rank <= fallbackRank) continue;
      fallback = lyrics;
      fallbackRank = rank;
      if (rank === 2) previewFallback(lyrics, rank);
    }
    return { lyrics: fallback };
  } finally {
    done = true;
    if (isCurrent() && onGimmicks && !hasCommunityGimmicks) void readTrack().then(() => {
      // Apple-only answers can miss a saved override on the linked Lyssna song.
      if (!hasCommunityGimmicks && appleGimmicks) onGimmicks(appleGimmicks);
    });
  }
}
