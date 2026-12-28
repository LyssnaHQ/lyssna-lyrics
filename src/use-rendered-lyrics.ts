import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Host } from "./host";
import type { Lyrics } from "./lyssna/types";
import { useLyricLanguageDisplay, useTranslatedLyrics } from "./lyssna/translated-lyrics";
import { filterWords } from "./lyssna/word-filter";
import { displayLyrics, needsWordSync } from "./word-sync";
import type { AudioAnalysisData } from "./experimental-word-sync";
import type { Settings } from "./settings";
import { subscribeSyllables, syllableGuide } from "./creator/syllable-guide";
import { subscribeCapitals, capitalGuide } from "./lyssna/capital-guide";

export function useRenderedLyrics(lyrics: Lyrics | undefined, trackId: string | undefined, duration: number, settings: Settings,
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
