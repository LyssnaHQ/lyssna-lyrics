import { ignoreFailure } from "./ignore-failure";
import { cancelEvent } from "./listen";
import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { FilePenLine, MessagesSquare, MicVocal } from "lucide-react";
import type { Host, Track } from "./host";
import { logDiagnostic, registerDiagnosticSampler } from "./diagnostics";
import { InstrumentalMessage, LyricsDisplay, LyricsSkeleton, WriterCredits } from "./lyssna/renderer";
import { rainbowMode } from "./lyssna/rainbow-text";
import { markerColour } from "./lyssna/highlighter";
import { SpaceGravityLyrics } from "./lyssna/space-gravity-lyrics";
import type { VisualiserFrame } from "./lyssna/visualiser-frame";
import type { Lyrics } from "./lyssna/types";
import { readMissingSongwriters, setSongLyricSource, type SyncVersions } from "./lyric-sources";
import { LyricCredits } from "./credits";
import { LyricPlayback, type LyricPlaybackOptions, type RenderLyrics } from "./lyric-playback";
import { requestLyssnaLyrics } from "./lyssna-provider";
import { InstrumentalAction } from "./instrumental-actions";
import { ReviewQuoteMenu, reviewQuoteTarget, type ReviewQuoteTarget } from "./creator/review-quote-menu";
import { LyricSplitDialog, type SplitTarget } from "./creator/lyric-split-dialog";
import type { ReviewQuote } from "./creator/review-quotes";
import { useLyssnaPlay } from "./lyssna-plays";
import { discordInvite } from "./support-links";
import { useRenderedLyrics } from "./use-rendered-lyrics";
import { useHangulFont } from "./font-settings";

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

type TrackLyricsProps = LyricPlaybackOptions & {
  lyrics?: Lyrics; waiting: boolean;
  visualiser?: RefObject<VisualiserFrame | null>;
  onReviewQuote?(quote: ReviewQuote): void;
  submittedLyrics?: Lyrics;
  sourceSwitch?: keyof SyncVersions;
};

export function TrackLyrics(options: TrackLyricsProps) {
  const { track, host, playing, settings, compact = false, view = window, fullView = !compact, duration,
    lyrics, waiting, localPlayback, visualiser, onReviewQuote, sourceSwitch, wrappedCue, submittedLyrics } = options;
  const sizeSurface = compact ? "now-playing" : !fullView ? "popout" : view === window ? "page" : "cinema";
  const lyricSizeSample = useLyricSizeDiagnostics(view, settings.lyric_size, sizeSurface);
  const playMarker = useLyssnaPlay(host, track.id, lyrics?.lyssna?.songId, lyrics?.external, playing, view);
  const gravity = fullView && settings.space_gravity && !!lyrics &&
    !lyrics.instrumental && (lyrics.synced || duration > 0);
  const estimateTiming = settings.experimental_word_sync || gravity || (!lyrics?.synced && settings.lyrics_highlighter);
  const rendered = useRenderedLyrics(lyrics, track.id, duration, settings, host, estimateTiming, settings.romanization_below, submittedLyrics);
  const offset = settings.lyric_offset_ms + (settings.lyric_song_offsets[track.id] ?? 0);
  function seek(ms: number) {
    const target = Math.max(0, Math.min(duration || Infinity, Math.round(ms - offset)));
    if (localPlayback) localPlayback.seek(target);
    else void host.seekLyric(track.id, target).catch(() => host.notifyError("Spotify couldn't seek to this lyric on the active device."));
    return target + offset;
  }
  const [quoteTarget, setQuoteTarget] = useState<ReviewQuoteTarget>();
  const interactive = settings.lyrics_interactive_menu;
  const [split, setSplit] = useState<SplitTarget>();
  useEffect(() => {
    setQuoteTarget(undefined);
    setSplit(undefined);
  }, [onReviewQuote, track.id, interactive]);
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
  const fallbackWriters = extraWriters?.trackId === track.id && extraWriters.lyrics === lyrics &&
    extraWriters.appleEnabled === appleEnabled ? extraWriters.names : undefined;
  const nextSync = sourceSwitch === "apple" ? "Apple Music" : "Community";
  const syncPrompt = sourceSwitch && <div className="lyrics-sync-prompt">
    <span className="rainbow-text">{nextSync} Sync is Available!</span>{" "}
    <button className="lyrics-sync-switch rainbow-text" type="button" aria-label={`Switch to ${nextSync} sync`} onClick={() => {
      try { setSongLyricSource(track, sourceSwitch, { revalidate: false }); }
      catch { host.notifyError("Couldn’t save this song’s lyrics source."); }
    }}>Switch?</button>
  </div>;

  const showGravity = gravity && rendered?.synced && rendered.lines.some((line) => line.words.length);
  const gravityCredits = showGravity && <div className="gravity-credit-details">
    <WriterCredits names={rendered.songwriters?.length ? rendered.songwriters : fallbackWriters ?? []} />
    <LyricCredits lyrics={rendered} expanded>
      {settings.lyrics_pinned_footer !== "off" && syncPrompt}
    </LyricCredits>
  </div>;
  const openQuoteMenu = rendered && (interactive || onReviewQuote) && ((event: MouseEvent<HTMLElement>) => {
    const target = reviewQuoteTarget(event, rendered);
    if (!target) return;
    cancelEvent(event);
    setQuoteTarget(target);
  });

  const wrapper = { display: "contents", ...useHangulFont(view.document, rendered, settings) };
  const marker = <span ref={playMarker} hidden />;
  const menu = (interactive || onReviewQuote) && quoteTarget && <ReviewQuoteMenu target={quoteTarget} view={view}
    onSplit={interactive ? setSplit : undefined}
    close={() => setQuoteTarget(undefined)} onQuote={onReviewQuote}
    onCopy={text => void host.copyText(text, view).catch(() => host.notifyError("Couldn't copy the lyrics."))} />;

  const render: RenderLyrics = (position, frameConsumer, upNext) => {
    if (!rendered) {
      if (waiting && settings.lyrics_skeleton) return <LyricsSkeleton />;
      if (!waiting && !settings.lyrics_no_lyrics_notice) return null;
      return <div className="lyrics-message" role="status" data-rainbow-lyrics={rainbowMode(settings.lyrics_rainbow, settings.reduce_motion)}><MicVocal />
        <h2 className="rainbow-text">{waiting ? "Finding lyrics…" : "Lyrics unavailable"}</h2>
      </div>;
    }
    const time = position + offset;
    return <div ref={lyricSizeSample} style={wrapper} onContextMenu={openQuoteMenu}>
      {marker}
      {rendered.instrumental ? <InstrumentalMessage lyrics={rendered} settings={settings} />
        : showGravity
        ? <SpaceGravityLyrics textBlur={settings.lyrics_text_blur !== false} lyrics={rendered} time={time} offset={offset}
          frameConsumer={frameConsumer} reduceMotion={settings.reduce_motion}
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
            {gravityCredits}
            {upNext}
          </div>} />
        : <LyricsDisplay pinSections={fullView} lyrics={rendered} positionMs={time} playing={playing} settings={settings}
          frameConsumer={frameConsumer} offset={offset} provisional={waiting}
          onSeek={seek} compact={compact} writers={fallbackWriters} upNext={upNext} syncPrompt={syncPrompt}
          reviewQuotes={!!onReviewQuote} followCue={wrappedCue} />}
      {menu}
      {interactive && split && <LyricSplitDialog target={split} copy={text => host.copyText(text, view)}
        close={() => setSplit(undefined)} />}
    </div>;
  };

  return <LyricPlayback options={options} rendered={rendered} render={render} />;
}
