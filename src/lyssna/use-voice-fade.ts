import { fixed } from "./motion-format";
import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { sortBoundaries, sortVocals, upperBound } from "../timeline";
import { lineClock } from "./lyric-timeline";
import type { LineVoice } from "./voice-colors";
import type { Line } from "./types";

const VOICE_FADE_MS = 500;

export function useVoiceFade(
  lines: RefObject<(HTMLElement | null)[]>,
  lyrics: Line[],
  voices: LineVoice[] | undefined,
  ends: number[],
  voiceLead: number,
  highlighter: boolean,
  playing: boolean,
  lyricTime: number,
) {
  const { voiceBoundaries, rows, finishes, expiries } = useMemo(() => {
    const voiceBoundaries: number[] = [];
    const rows: number[] = [];
    voices?.forEach((voice, index) => {
      if (!voice?.lineRgb) return;
      rows.push(index);
      const line = lyrics[index];
      voiceBoundaries.push(ends[index], ends[index] + VOICE_FADE_MS);
      // Stop the frame fast path before the animator paints its first sweep.
      if (voiceLead && (line.words.length || highlighter)) voiceBoundaries.push(line.start_ms - voiceLead);
    });
    sortVocals(rows, index => ends[index]);
    sortBoundaries(voiceBoundaries);
    const finishes = rows.map(index => ends[index]);
    return { voiceBoundaries, rows, finishes, expiries: finishes.map(end => end + VOICE_FADE_MS) };
  }, [voices, lyrics, ends, voiceLead, highlighter]);

  // Overlapping singers may finish out of order. The fading rows are a
  // contiguous slice in finish order, even after seeking backwards.
  const voiceTime = lineClock(voiceBoundaries, lyricTime);
  const fading = useMemo(() => rows.slice(
    upperBound(expiries, voiceTime), upperBound(finishes, voiceTime),
  ), [rows, finishes, expiries, voiceTime]);

  // Only the main text uses the fading tint. Keep it off translations
  // and readings, and leave the word springs on the display clock.
  const lastFade = useRef({ rows: fading, at: -Infinity, time: -Infinity });
  const paintFade = useCallback((time: number) => {
    if (!fading.length) return;
    const last = lastFade.current;
    const now = performance.now();
    if (playing && last.rows === fading && time >= last.time && time - last.time < 100 &&
      now - last.at < 1000 / 30 - 1) return;
    const entering = last.rows !== fading || last.at === -Infinity;
    last.rows = fading;
    last.at = now;
    last.time = time;
    for (const i of fading) {
      const row = lines.current[i];
      if (!row || (!entering && playing && !row.hasAttribute("data-lyric-near"))) continue;
      const presence = 1 - (time - ends[i]) / VOICE_FADE_MS;
      (row.firstElementChild as HTMLElement | null)?.style.setProperty("--voice-fade", fixed(presence, 4));
    }
  }, [fading, ends, playing]);
  useLayoutEffect(() => paintFade(lyricTime), [paintFade, lyricTime]);
  return { voiceBoundaries, voiceTime, fading, paintFade };
}
