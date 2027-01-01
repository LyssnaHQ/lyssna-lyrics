import { useMemo, useRef } from "react";
import type { Host } from "./host";
import { useTrackLyrics } from "./use-track-lyrics";
import { spotifySongKey } from "./spotify-song";
import { LyricsDisplay } from "./lyssna/renderer";
import type { Lyrics } from "./lyssna/types";
import type { Settings } from "./settings";
import { appFontStyles, useHangulFont } from "./font-settings";
import { LyricCredits } from "./credits";
import { usePlayback, usePosition, type PositionFrame } from "./playback";
import type { WrappedLyricCache } from "./wrapped-lyrics";
import { useLiveSettings } from "./use-live-settings";
import { useRenderedLyrics } from "./use-rendered-lyrics";

export function WrappedCaptions({ host, uri, preloadedLyrics }: { host: Host; uri: string; preloadedLyrics: WrappedLyricCache }) {
  const { track: nativeTrack, playing } = usePlayback(host);
  const track = nativeTrack?.id === spotifySongKey(uri) ? nativeTrack : null;
  const preferences = useLiveSettings();
  const settings = useMemo(() => ({ ...preferences, lyrics_translations: false }), [preferences]);
  const duration = track ? host.duration() : 0;
  const { lyrics } = useTrackLyrics(track, duration, window, settings, host, { preloadedLyrics });
  const rendered = useRenderedLyrics(lyrics, track?.id, duration, settings, host, settings.experimental_word_sync, false);
  const captions = useMemo(() => rendered && { ...rendered, lines: rendered.lines.filter(line => line.text.trim()) }, [rendered]);
  const hangul = useHangulFont(document, captions, settings);
  if (!track || !captions?.synced || captions.instrumental || !captions.lines.length) return null;
  const offset = settings.lyric_offset_ms + (settings.lyric_song_offsets[track.id] ?? 0);
  const fonts = { ...appFontStyles(settings), ...hangul };
  return <div className="wrapped-captions lyssna-lyrics-view" aria-label="Lyrics" style={fonts} data-lyrics-source={captions.source}>
    <WrappedLyricLines key={track.id} host={host} lyrics={captions} playing={playing} offset={offset} settings={settings} />
    <div className="wrapped-lyric-credit"><LyricCredits lyrics={captions} expanded /></div>
  </div>;
}

function WrappedLyricLines({ host, lyrics, playing, offset, settings }: {
  host: Host; lyrics: Lyrics; playing: boolean; offset: number; settings: Settings;
}) {
  const frameConsumer = useRef<PositionFrame["current"]>(undefined);
  const time = usePosition(host, playing, window, host.position, 0, frameConsumer) + offset;
  return <LyricsDisplay lyrics={lyrics} positionMs={time} playing={playing} settings={settings}
    frameConsumer={frameConsumer} offset={offset} compact captions />;
}
