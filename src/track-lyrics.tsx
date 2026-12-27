import { ignoreFailure } from "./ignore-failure";
import { cancelEvent } from "./listen";
import { useTrackLyrics } from "./use-track-lyrics";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type RefObject } from "react";
import { FilePenLine, MessagesSquare, MicVocal } from "lucide-react";
import type { Host, Track } from "./host";
import { logDiagnostic, registerDiagnosticSampler } from "./diagnostics";
import { spotifySongKey } from "./spotify-song";
import { LyricsDisplay, LyricsSkeleton, WriterCredits } from "./lyssna/renderer";
import { rainbowMode } from "./lyssna/rainbow-text";
import { markerColour } from "./lyssna/highlighter";
import { SpaceGravityLyrics } from "./lyssna/space-gravity-lyrics";
import type { VisualiserFrame } from "./lyssna/visualiser-frame";
import type { Lyrics } from "./lyssna/types";
import { useLyricLanguageDisplay, useTranslatedLyrics } from "./lyssna/translated-lyrics";
import { filterWords } from "./lyssna/word-filter";
import { displayLyrics, needsWordSync } from "./word-sync";
import type { AudioAnalysisData } from "./experimental-word-sync";
import type { Settings } from "./settings";
import { appFontStyles } from "./font-settings";
import { preloadQueuedLyrics, readMissingSongwriters, setSongLyricSource, type SyncVersions } from "./lyric-sources";
import { LyricCredits } from "./credits";
import { TrackArtwork } from "./spotify-artwork";
import { usePlayback, usePosition } from "./playback";
import { subscribeSyllables, syllableGuide } from "./creator/syllable-guide";
import { subscribeCapitals, capitalGuide } from "./lyssna/capital-guide";
import { requestLyssnaLyrics } from "./lyssna-provider";
import { InstrumentalAction } from "./instrumental-actions";
import type { CreatorPlayback } from "./creator/surface";
import { ReviewQuoteMenu, reviewQuoteTarget, type ReviewQuoteTarget } from "./creator/review-quote-menu";
import type { ReviewQuote } from "./creator/review-quotes";
import type { WrappedCue } from "./wrapped-playback";
import type { WrappedLyricCache } from "./wrapped-lyrics";
import { useLyssnaPlay } from "./lyssna-plays";
import { discordInvite } from "./support-links";
import { useLiveSettings } from "./use-live-settings";

export function WrappedCaptions({ host, uri, preloadedLyrics }: { host: Host; uri: string; preloadedLyrics: WrappedLyricCache }) {
  const { track: nativeTrack, playing } = usePlayback(host);
  const track = nativeTrack?.id === spotifySongKey(uri) ? nativeTrack : null;
  const preferences = useLiveSettings();
  const settings = useMemo(() => ({ ...preferences, lyrics_translations: false }), [preferences]);
  const duration = track ? host.duration() : 0;
  const { lyrics } = useTrackLyrics(track, duration, window, settings, host, { preloadedLyrics });
  const rendered = useRenderedLyrics(lyrics, track?.id, duration, settings, host, settings.experimental_word_sync, false);
  const captions = useMemo(() => rendered && { ...rendered, lines: rendered.lines.filter(line => line.text.trim()) }, [rendered]);
  if (!track || !captions?.synced || captions.instrumental || !captions.lines.length) return null;
  const offset = settings.lyric_offset_ms + (settings.lyric_song_offsets[track.id] ?? 0);
  const fonts = appFontStyles(settings);
  return <div className="wrapped-captions lyssna-lyrics-view" aria-label="Lyrics" style={fonts} data-lyrics-source={captions.source}>
    <WrappedLyricLines key={track.id} host={host} lyrics={captions} playing={playing} offset={offset} settings={settings} />
    <div className="wrapped-lyric-credit"><LyricCredits lyrics={captions} expanded /></div>
  </div>;
}

function WrappedLyricLines({ host, lyrics, playing, offset, settings }: {
  host: Host; lyrics: Lyrics; playing: boolean; offset: number; settings: Settings;
}) {
  const frameConsumer = useRef<((position: number) => boolean) | undefined>(undefined);
  const time = usePosition(host, playing, window, host.position, 0, frameConsumer) + offset;
  return <LyricsDisplay lyrics={lyrics} positionMs={time} playing={playing} settings={settings}
    frameConsumer={frameConsumer} offset={offset} compact captions />;
}

function useRenderedLyrics(lyrics: Lyrics | undefined, trackId: string | undefined, duration: number, settings: Settings,
  host: Host, estimateTiming: boolean, romanizationBelow: boolean, submittedLyrics?: Lyrics) {
  const [analysis, setAnalysis] = useState<{ trackId: string; data: AudioAnalysisData }>();
  const analyse = useMemo(() => !!trackId && !!lyrics && estimateTiming && needsWordSync(lyrics, duration),
    [trackId, lyrics, estimateTiming, duration]);
  useEffect(() => {
    if (!analyse || !trackId) return;
    let active = true;
    void host.analysis(trackId)?.then((data) => {
      if (active && data) setAnalysis({ trackId, data: { track: data.track, segments: data.segments ?? [], beats: data.beats ?? [] } });
    });
    return () => { active = false; };
  }, [host, trackId, analyse]);
  const analysisForTrack = analysis?.trackId === trackId ? analysis?.data : undefined;
  const translated = useTranslatedLyrics(lyrics, settings.lyrics_translations && settings.lyrics_translate, submittedLyrics);
  const syllables = !settings.experimental_word_sync || !settings.estimate_syllables ? "off"
    : settings.split_existing_words ? "all" : "estimated";
  const splits = useSyncExternalStore(subscribeSyllables, () => syllables === "off" ? "" : syllableGuide().version);
  useSyncExternalStore(subscribeCapitals, () => settings.lyrics_word_filter === "sentence" ? capitalGuide().version : "");
  const timedLyrics = useMemo(() => displayLyrics(translated, estimateTiming, duration, analysisForTrack, syllables),
    [translated, estimateTiming, duration, analysisForTrack, syllables, splits]);
  return filterWords(useLyricLanguageDisplay(timedLyrics, settings, romanizationBelow),
    settings.lyrics_word_filter);
}

export function MissingLyrics({ track, host, openCreator, searchAgain, openTtml }: {
  track: Track; host: Host; openCreator?: () => void;
  searchAgain: () => void; openTtml: (trigger: HTMLButtonElement) => void;
}) {
  const [requesting, setRequesting] = useState(false);
  const [requested, setRequested] = useState(false);
  const [markNotice, setMarkNotice] = useState<{ message: string; error?: true }>();
  async function request() {
    setRequesting(true);
    setMarkNotice(undefined);
    try {
      const count = await requestLyssnaLyrics(track);
      setRequested(true);
      setMarkNotice({ message: count === 1 ? "Requested. You’re the first to ask for lyrics." : `Requested. ${count} people want lyrics for this song.` });
    } catch (error) {
      setMarkNotice({ message: error instanceof Error ? error.message : "Couldn’t request lyrics.", error: true });
    } finally {
      setRequesting(false);
    }
  }

  return <div className="lyrics-message lyssna-missing-lyrics">
    <MicVocal aria-hidden="true" />
    <h2 role="status">No lyrics yet</h2>
    <p>Nobody has synced this song yet. Sync it in the TTML Creator, or ask the community on Discord.</p>
    <div className="lyssna-missing-actions">
      {openCreator && <button className="lyssna-missing-action" type="button" onClick={openCreator}>
        <FilePenLine size={18} aria-hidden="true" />
        Open TTML Creator
      </button>}
      <a className="lyssna-missing-action" href={discordInvite} target="_blank" rel="noopener noreferrer">
        <MessagesSquare size={18} aria-hidden="true" />
        Join our Discord
      </a>
    </div>
    <div className="lyssna-missing-links">
      <button type="button" onClick={searchAgain}>Search again</button>
      <span aria-hidden="true">·</span>
      <button type="button" aria-haspopup="dialog" onClick={(event) => openTtml(event.currentTarget)}>Import a lyric file</button>
      {!track.local && <>
        <span aria-hidden="true">·</span>
        <button type="button" onClick={() => void request()} disabled={requesting || requested}>
          {requested ? "Requested" : requesting ? "Requesting…" : "Request lyrics"}</button>
        <InstrumentalAction track={track} host={host}
          notify={(message, error) => setMarkNotice({ message, error: error ? true : undefined })} />
      </>}
    </div>
    {markNotice && <small role={markNotice.error ? "alert" : "status"}>{markNotice.message}</small>}
  </div>;
}

function useLyricSizeDiagnostics(view: Window, size: number, surface: "page" | "cinema" | "popout" | "now-playing") {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => registerDiagnosticSampler(() => {
    const content = root.current;
    if (!content?.isConnected) return;
    const layout = content.querySelector(".lyric-scroll, .gravity-stage");
    const sample = content.querySelector(".gravity-word[data-spawned]:not(.background), .lyric-line:not(.background-vocal) .lyric-main") ??
      content.querySelector(".gravity-line:not(.background-vocal)");
    const style = sample ? view.getComputedStyle(sample) : undefined;
    logDiagnostic?.("lyrics", "lyric-size-rendered", {
      settingSize: Number.isFinite(size) ? size : undefined,
      surface,
      compact: surface === "now-playing" || !!content.closest(".lyrics-page.narrow"),
      gravity: !!layout?.matches(".gravity-stage"),
      sampleFound: !!style,
      fontSizePx: style ? Number.parseFloat(style.fontSize) : undefined,
      cssLyricSizePx: style ? Number.parseFloat(style.getPropertyValue("--lyric-size")) : undefined,
      lyricsWidth: layout?.clientWidth, lyricsHeight: layout?.clientHeight,
      outerWidth: view.outerWidth, outerHeight: view.outerHeight,
      viewportWidth: view.innerWidth, viewportHeight: view.innerHeight,
      pixelRatio: view.devicePixelRatio, viewportScale: view.visualViewport?.scale,
      fullscreen: !!view.document.fullscreenElement,
    });
  }), [view, size, surface]);
  return root;
}

export function TrackLyrics({ track, host, playing, settings, compact = false, view = window, fullView = !compact, duration, lyrics, waiting, localPlayback, visualiser, onReviewQuote, sourceSwitch, wrappedCue, submittedLyrics }: {
  track: Track; host: Host; playing: boolean; settings: Settings; compact?: boolean; view?: Window; fullView?: boolean;
  duration: number; lyrics?: Lyrics; waiting: boolean; localPlayback?: CreatorPlayback;
  visualiser?: RefObject<VisualiserFrame | null>;
  onReviewQuote?(quote: ReviewQuote): void;
  submittedLyrics?: Lyrics;
  sourceSwitch?: keyof SyncVersions;
  wrappedCue?: WrappedCue;
}) {
  const sizeSurface = compact ? "now-playing" : !fullView ? "popout" : view === window ? "page" : "cinema";
  const lyricSizeSample = useLyricSizeDiagnostics(view, settings.lyric_size, sizeSurface);
  const playMarker = useLyssnaPlay(host, track.id, lyrics?.lyssna?.songId, lyrics?.external, playing, view);
  const gravity = fullView && settings.space_gravity && !!lyrics &&
    !lyrics.instrumental && (lyrics.synced || duration > 0);
  const estimateTiming = settings.experimental_word_sync || gravity || (!lyrics?.synced && settings.lyrics_highlighter);
  const rendered = useRenderedLyrics(lyrics, track.id, duration, settings, host, estimateTiming, settings.romanization_below, submittedLyrics);
  const frameConsumer = useRef<((position: number) => boolean) | undefined>(undefined);
  // Only the queue and credits need time while waiting or showing static text.
  const timed = wrappedCue || (rendered?.synced && !rendered.instrumental && rendered.lines.length);
  const position = usePosition(host, playing, view, localPlayback?.read, timed ? 0 : 250, frameConsumer);
  const offset = settings.lyric_offset_ms + (settings.lyric_song_offsets[track.id] ?? 0);
  // Spotify's progress can still report the previous position while a preview seek settles.
  const pendingCue = wrappedCue && performance.now() - wrappedCue.requestedAt < 750 &&
    (position < wrappedCue.positionMs || position > wrappedCue.positionMs + 1000);
  const time = (pendingCue ? wrappedCue.positionMs : position) + offset;
  function seek(ms: number) {
    const target = Math.max(0, Math.min(duration || Infinity, Math.round(ms - offset)));
    if (localPlayback) localPlayback.seek(target);
    else void host.seekLyric(track.id, target).catch(() => host.notifyError("Spotify couldn't seek to this lyric on the active device."));
    return target + offset;
  }
  const [quoteTarget, setQuoteTarget] = useState<ReviewQuoteTarget>();
  useEffect(() => setQuoteTarget(undefined), [onReviewQuote]);
  const [extraWriters, setExtraWriters] = useState<{ trackId: string; lyrics: Lyrics; appleEnabled: boolean; names: string[] }>();
  const appleEnabled = lyrics?.source !== "TTML Creator" && !settings.lyrics_sources_disabled.includes("apple");
  useEffect(() => {
    if (waiting || !lyrics?.lines.length || lyrics.songwriters?.length) return;
    if (lyrics.source === "TTML Creator" && lyrics.songwriters) return;
    let active = true;
    void readMissingSongwriters(track, duration, lyrics, host, appleEnabled).then((names) => {
      if (active && names?.length) setExtraWriters({ trackId: track.id, lyrics, appleEnabled, names });
    }).catch(ignoreFailure);
    return () => { active = false; };
  }, [track, duration, host, lyrics, appleEnabled, waiting]);
  const { lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated } = settings;
  const nearEnd = playing && !localPlayback && !wrappedCue && duration > 0 &&
    position >= duration - 10_000 && position < duration;
  useEffect(() => {
    if (!nearEnd || view.document.hidden || !navigator.onLine || host.repeat() === "track") return;
    let active = true;
    const timer = view.setTimeout(() => {
      const seen = new Set([track.id]);
      const upcoming = [host.upcomingLyrics(0), host.upcomingLyrics(1)];
      const preload = async () => {
        for (const [index, next] of upcoming.entries()) {
          if (!next || seen.has(next.id)) continue;
          const current = () => active && !view.document.hidden && navigator.onLine &&
            host.repeat() !== "track" && host.upcomingLyrics(index)?.id === next.id;
          if (!current()) break;
          seen.add(next.id);
          await preloadQueuedLyrics(next, host, { lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated },
            current).catch(ignoreFailure);
        }
      };
      void preload();
    }, 350);
    return () => { active = false; view.clearTimeout(timer); };
  }, [nearEnd, host, lyrics_source_order, lyrics_sources_disabled, lyrics_display_uncurated, track.id, view]);
  const fallbackWriters = extraWriters?.trackId === track.id && extraWriters.lyrics === lyrics &&
    extraWriters.appleEnabled === appleEnabled ? extraWriters.names : undefined;
  const queueSecond = fullView && settings.lyrics_up_next && duration > 0 && position >= duration - 30_000
    ? Math.floor(position / 1000) : undefined;
  const upNext = useMemo(() => {
    const upcoming = queueSecond === undefined ? undefined : host.upcoming();
    return upcoming && <div className="lyrics-up-next">
      <button type="button" className="lyrics-up-next-body first" onClick={host.next}>
        <TrackArtwork key={upcoming.image || `${upcoming.title}:${upcoming.artist}`} src={upcoming.image} alternate={upcoming.alternate} />
        <span className="lyrics-up-next-text"><small className="rainbow-text">Up next</small>
          <strong className="lyrics-up-next-title rainbow-text">{upcoming.title}</strong>
          <span className="lyrics-up-next-artist rainbow-text">{upcoming.artist}</span></span>
      </button>
    </div>;
  }, [host, queueSecond, track.id]);
  const nextSync = sourceSwitch === "apple" ? "Apple Music" : "Community";
  const syncPrompt = sourceSwitch && <div className="lyrics-sync-prompt">
    <span className="rainbow-text">{nextSync} Sync is Available!</span>{" "}
    <button className="lyrics-sync-switch rainbow-text" type="button" aria-label={`Switch to ${nextSync} sync`} onClick={() => {
      try { setSongLyricSource(track, sourceSwitch, { revalidate: false }); }
      catch { host.notifyError("Couldn’t save this song’s lyrics source."); }
    }}>Switch?</button>
  </div>;

  if (rendered) {
    const openQuoteMenu = onReviewQuote && ((event: MouseEvent<HTMLElement>) => {
      const target = reviewQuoteTarget(event, rendered);
      if (!target) return;
      cancelEvent(event);
      setQuoteTarget(target);
    });
    return <div ref={lyricSizeSample} style={{ display: "contents" }} onContextMenu={openQuoteMenu}>
      <span ref={playMarker} hidden />
      {gravity && rendered.synced && rendered.lines.some((line) => line.words.length)
        ? <SpaceGravityLyrics lyrics={rendered} time={time} offset={offset}
          frameConsumer={wrappedCue ? undefined : frameConsumer} reduceMotion={settings.reduce_motion}
          rainbow={settings.lyrics_rainbow}
          tuning={settings.lyrics_animator} visualiser={visualiser} onSeek={(ms) => seek(ms - (playing && settings.lyrics_seek_compensation ? 300 : 0))}
          wordDensity={settings.gravity_word_density}
          maxRotation={settings.gravity_max_rotation}
          rotationSpeed={settings.gravity_rotation_speed / 100}
          bounceWords={settings.gravity_bounce}
          currentLineOnly={settings.gravity_current_line}
          highlighter={settings.lyrics_highlighter ? markerColour(settings.lyrics_highlighter_color) : undefined}
          linkWidth={settings.gravity_links ? settings.gravity_link_width / 100 : 0}
          credits={<div className={upNext ? "lyric-credits-row" : undefined}>
            <div className="gravity-credit-details">
              <WriterCredits names={rendered.songwriters?.length ? rendered.songwriters : fallbackWriters ?? []} />
              <LyricCredits lyrics={rendered} expanded>
                {settings.lyrics_pinned_footer !== "off" && syncPrompt}
              </LyricCredits>
            </div>
            {upNext}
          </div>} />
        : <LyricsDisplay lyrics={rendered} positionMs={time} playing={playing} settings={settings}
          frameConsumer={wrappedCue ? undefined : frameConsumer} offset={offset} provisional={waiting}
          onSeek={seek} compact={compact} writers={fallbackWriters} upNext={upNext} syncPrompt={syncPrompt}
          reviewQuotes={!!onReviewQuote} followCue={wrappedCue} />}
      {onReviewQuote && quoteTarget && <ReviewQuoteMenu target={quoteTarget} view={view}
        close={() => setQuoteTarget(undefined)} onQuote={onReviewQuote}
        onCopy={text => void host.copyText(text, view).catch(() => host.notifyError("Couldn't copy the lyrics."))} />}
    </div>;
  }
  if (waiting && settings.lyrics_skeleton) return <LyricsSkeleton />;
  if (!waiting && !settings.lyrics_no_lyrics_notice) return null;
  return <div className="lyrics-message" role="status" data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, settings.reduce_motion)}><MicVocal />
    <h2 className="rainbow-text">{waiting ? "Finding lyrics…" : "Lyrics unavailable"}</h2>
  </div>;
}
