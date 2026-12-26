import { useCallback, useMemo } from "react";
import { resolveSongVoices, type LineVoice } from "../lyssna/voice-colors";
import { sectionVoices, type CreatorLine } from "./ttml-creator-model";
import { applyVoicePalette, voicePalette } from "./voice-palette";
import { headingVoices, shownVoicePalette, useStoredVoiceColors, useVoiceColorFetch } from "./voice-suggestions";

function hasMultipleColors(lines: LineVoice[]) {
  let first: string | undefined;
  for (const line of lines) {
    if (!line.headingVoices) continue;
    for (const { rgb } of line.headingVoices) {
      first ??= rgb;
      if (rgb !== first) return true;
    }
  }
  return false;
}

export function useCreatorColors(
  lines: CreatorLine[],
  trackUri: string | undefined,
  suggestColors: boolean,
  beginTask: () => () => void,
) {
  const sectionSingers = useMemo(() => {
    let voices: string[] = [];
    return lines.map((line, index) => {
      if (line.part) voices = sectionVoices(lines, index);
      return voices;
    });
  }, [lines]);
  const voices = useMemo(() => suggestColors ? headingVoices(lines) : [], [lines, suggestColors]);
  useVoiceColorFetch(voices, beginTask);
  const { stored, dismissed } = useStoredVoiceColors(trackUri);
  const withColors = useCallback((draft: CreatorLine[]) => {
    if (!suggestColors) return draft;
    const names = draft === lines ? voices : headingVoices(draft);
    return applyVoicePalette(draft, shownVoicePalette(names, voicePalette(draft), stored, dismissed));
  }, [suggestColors, lines, voices, stored, dismissed]);
  const colored = useMemo(() => withColors(lines), [lines, withColors]);
  const singerColors = useMemo(() => resolveSongVoices(colored.map((line, index) => {
    const voice = sectionSingers[index].indexOf(line.sungBy ?? "");
    return { section: line.part, section_singer: line.singer, voiceColors: line.voiceColors,
      sung_by: voice > 0 ? `voice-${voice + 1}` : undefined };
  })), [colored, sectionSingers]);
  // Count the whole song so a solo section in a duet keeps its singer's color.
  const multipleColors = useMemo(() => hasMultipleColors(singerColors), [singerColors]);
  const wordRgb = useCallback((index: number, singer?: string) => {
    const colors = singerColors[index];
    if (!colors || (!multipleColors && !lines[index].background)) return;
    return colors.voiceRgbs?.[sectionSingers[index].indexOf(singer ?? "")] ?? colors.lineRgb;
  }, [multipleColors, lines, singerColors, sectionSingers]);
  return { colored, withColors, singerColors, sectionSingers, wordRgb };
}
