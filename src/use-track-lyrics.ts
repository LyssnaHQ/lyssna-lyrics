import { onVisibilityChange } from "./listen";
import { useEffect, useMemo, useState } from "react";
import { type Host, type Track } from "./host";
import { logDiagnostic } from "./diagnostics";
import type { Lyrics } from "./lyssna/types";
import { type Settings } from "./settings";
import { lyricsChanged } from "./local-lyrics";
import { sourcesFromOrder, useSourceOrder } from "./use-source-order";
import { readLyricsSelection, songLyricSource, type SyncVersions } from "./lyric-sources";
import type { SongGimmicks } from "./lyssna-gimmicks";
import { lyssnaInstallReady } from "./lyssna-api";
import { applyRecentApproval, resumeLyssnaRequests } from "./lyssna-provider";
import type { WrappedLyricCache } from "./wrapped-lyrics";
import { lyssnaSessionIdentity, subscribeLyssnaAccount } from "./lyssna-account";

const provisionalLyricsDelayMs = 120;

export function useTrackLyrics(song: Track | null, duration: number, view: Window, settings: Settings, host: Host,
  { seasonal = false, preloadedLyrics, paused = false }: { seasonal?: boolean; preloadedLyrics?: WrappedLyricCache; paused?: boolean } = {}) {
  // The player can fill in artwork, year and links after lyrics are ready.
  // Preserve the current lines and lookup until a search field changes.
  const track = useMemo(() => song, [song?.id, song?.isrc, song?.title, song?.artist, song?.artists, song?.album,
    song?.dj, song?.local, song?.local && song.albumUri]);
  const captions = !!preloadedLyrics;
  const [result, setResult] = useState<{ track: Track; sourceKey: string; lyrics?: Lyrics; syncVersions?: SyncVersions; waiting: boolean }>();
  const [season, setSeason] = useState<{ trackId: string; gimmicks: SongGimmicks }>();
  const sourceOrder = useSourceOrder(settings);
  const appleSyncPreference = settings.lyrics_apple_sync_preference;
  const displayUncurated = settings.lyrics_display_uncurated;
  const allowLrcRedAi = settings.lrcred_allow_ai_syncs;
  const sourceKey = `${sourceOrder}/${appleSyncPreference}/${displayUncurated}/${allowLrcRedAi}`;
  useEffect(() => {
    if (!track) {
      setResult(undefined);
      return;
    }
    if (paused) return;
    const currentTrack = track;
    const enabled = sourcesFromOrder(sourceOrder);
    let generation = 0;
    let timer = 0;
    let provisionalTimer = 0;
    let retries = 0;
    let lastLyrics: Lyrics | undefined;
    let preference = songLyricSource(currentTrack);
    let foreground = true;
    async function read() {
      view.clearTimeout(timer);
      view.clearTimeout(provisionalTimer);
      const current = ++generation;
      const preferred = preference;
      let unavailable = false;
      let candidate: Lyrics | undefined;
      const lookupDuration = preloadedLyrics ? await preloadedLyrics.duration(currentTrack.id, duration) : duration;
      if (generation !== current) return;
      const prepared = current === 1 && preloadedLyrics
        ? await preloadedLyrics.prepared(currentTrack, lookupDuration, enabled, {
          preferred, appleSyncPreference, displayUncurated, allowLrcRedAi,
        }) : undefined;
      if (generation !== current) return;
      const { lyrics, syncVersions } = prepared ?? await readLyricsSelection(currentTrack, lookupDuration, enabled, host, {
        preferred, appleSyncPreference, forCaptions: captions, displayUncurated, allowLrcRedAi,
        isCurrent: () => generation === current,
        previousLyrics: lastLyrics,
        onUnavailable: () => { unavailable = true; },
        onGimmicks: seasonal ? (gimmicks) => {
          if (generation === current) setSeason({ trackId: currentTrack.id, gimmicks });
        } : undefined,
        onProvisionalLyrics: !foreground ? undefined : (lyrics, submitted) => {
          if (generation !== current) return;
          if (submitted) {
            view.clearTimeout(provisionalTimer);
            setResult({ track: currentTrack, sourceKey, lyrics, waiting: true });
            return;
          }
          // Show the best answer that arrived during a single short grace
          // period. Another answer must not restart the delay.
          const first = !candidate;
          candidate = lyrics;
          const showProvisional = () => {
            if (generation !== current) return;
            const ready = candidate;
            setResult(previous => previous?.track === currentTrack && previous.sourceKey === sourceKey && previous.lyrics
              ? previous : { track: currentTrack, sourceKey, lyrics: ready, waiting: true });
          };
          if (captions) showProvisional();
          else if (first) provisionalTimer = view.setTimeout(showProvisional, provisionalLyricsDelayMs);
        },
      }).catch(() => {
        unavailable = true;
        return { lyrics: lastLyrics, syncVersions: undefined };
      });
      if (generation !== current) return;
      foreground = false;
      lastLyrics = lyrics;
      logDiagnostic?.("lyrics", "source-selected", {
        provider: !lyrics ? "none" : ["Apple Music", "Lyssna", "Unison", "lrc.red", "Spotify", "LRCLIB", "Imported TTML"]
          .includes(lyrics.source) ? lyrics.source : "other",
        unavailable, retries,
      });
      view.clearTimeout(provisionalTimer);
      setResult((previous) => previous?.track === currentTrack && previous.sourceKey === sourceKey &&
        previous.lyrics === lyrics && previous.syncVersions?.apple === syncVersions?.apple &&
        previous.syncVersions?.lyssna === syncVersions?.lyssna && !previous.waiting
        ? previous : { track: currentTrack, sourceKey, lyrics, syncVersions, waiting: false });
      if (!captions && !view.document.hidden && navigator.onLine) {
        if (unavailable && retries < 2) {
          retries++;
          timer = view.setTimeout(read, retries === 1 ? 15_000 : 45_000);
        } else if (enabled.includes("lyssna") || enabled.includes("apple") || preferred === "lyssna" || preferred === "apple") {
          if (!unavailable) retries = 0;
          timer = view.setTimeout(read, 60_000);
        }
      }
    }
    function restart(event?: Event) {
      if (event instanceof CustomEvent && Array.isArray(event.detail) && !event.detail.includes(currentTrack.id)) return;
      const nextPreference = songLyricSource(currentTrack);
      const sourceChanged = preference !== nextPreference;
      preference = nextPreference;
      lastLyrics = undefined;
      retries = 0;
      setResult((previous) => {
        const sameTrack = previous?.track === currentTrack && previous.sourceKey === sourceKey ? previous : undefined;
        const syncVersions = sameTrack?.syncVersions;
        if (!captions && sourceChanged && syncVersions && (nextPreference === "apple" || nextPreference === "lyssna")) {
          return { track: currentTrack, sourceKey, lyrics: syncVersions[nextPreference], syncVersions, waiting: false };
        }
        return {
          track: currentTrack, sourceKey, waiting: enabled.length > 0 || !!preference,
          lyrics: captions || (event && !sourceChanged) ? applyRecentApproval(sameTrack?.lyrics) : undefined,
          syncVersions: captions || (event && !sourceChanged) ? syncVersions : undefined,
        };
      });
      foreground = true;
      void read();
    }
    const resume = () => { if (!view.document.hidden) void read(); };
    const reconnect = () => {
      resumeLyssnaRequests();
      resume();
    };
    let account = lyssnaSessionIdentity();
    const stopWatchingAccount = subscribeLyssnaAccount(() => {
      const next = lyssnaSessionIdentity();
      if (account === next) return;
      account = next;
      if (!enabled.includes("apple") && preference !== "apple" &&
        !enabled.includes("lyssna") && preference !== "lyssna") return;
      lastLyrics = undefined;
      retries = 0;
      void read();
    });
    window.addEventListener(lyricsChanged, restart);
    window.addEventListener("online", reconnect);
    window.addEventListener(lyssnaInstallReady, reconnect);
    const stopVisibility = onVisibilityChange(resume, view.document);
    restart();
    return () => {
      generation++;
      view.clearTimeout(timer);
      view.clearTimeout(provisionalTimer);
      stopWatchingAccount();
      window.removeEventListener(lyricsChanged, restart);
      window.removeEventListener("online", reconnect);
      window.removeEventListener(lyssnaInstallReady, reconnect);
      stopVisibility();
    };
  }, [track, duration, view, host, sourceOrder, sourceKey, appleSyncPreference, displayUncurated, allowLrcRedAi, seasonal, captions, preloadedLyrics, paused]);
  const current = result && result.track === track && result.sourceKey === sourceKey ? result : undefined;
  const sourceSwitch: keyof SyncVersions | undefined = current?.syncVersions &&
    (current.lyrics === current.syncVersions.apple ? "lyssna" : "apple");
  const gimmicks = season?.trackId === track?.id ? season?.gimmicks : undefined;
  return { lyrics: current?.lyrics, waiting: current?.waiting ?? (!!track && !!sourceOrder), sourceSwitch, gimmicks };
}
