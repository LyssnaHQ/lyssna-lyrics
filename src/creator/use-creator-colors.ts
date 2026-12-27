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

type VoiceRow = Pick<CreatorLine, "part" | "singer" | "voiceColors" | "sungBy" | "background">;

// A timing edit replaces the line object without changing its voices. Keep
// one snapshot per editor, without retaining old units or whole drafts.
function createVoiceSelector() {
  let rows: VoiceRow[] = [];
  return (lines: CreatorLine[]) => {
    if (rows.length === lines.length && lines.every((line, index) => {
      const row = rows[index];
      return row.part === line.part && row.singer === line.singer && row.sungBy === line.sungBy &&
        row.voiceColors === line.voiceColors && row.background === line.background;
    })) return rows;
    rows = lines.map(({ part, singer, sungBy, voiceColors, background }) =>
      ({ part, singer, sungBy, voiceColors, background }));
    return rows;
  };
}

// Only copy headings whose suggested colors differ from the draft. Keep
// unchanged copies stable so the TTML exporter can reuse their paragraphs.
function colorOverlay(rows: VoiceRow[], painted: VoiceRow[]) {
  if (painted === rows) return;
  const changes: { index: number; source?: CreatorLine; result?: CreatorLine }[] = [];
  painted.forEach((row, index) => {
    if (row !== rows[index]) changes.push({ index });
  });
  return (lines: CreatorLine[]) => {
    const result = lines.slice();
    for (const change of changes) {
      const { index } = change;
      const line = lines[index];
      if (change.source !== line || !change.result) {
        change.source = line;
        change.result = { ...line, voiceColors: painted[index].voiceColors };
      }
      result[index] = change.result;
    }
    return result;
  };
}

export function useCreatorColors(
  lines: CreatorLine[],
  trackUri: string | undefined,
  suggestColors: boolean,
  beginTask: () => () => void,
) {
  const select = useMemo(createVoiceSelector, []);
  const rows = useMemo(() => select(lines), [select, lines]);
  const sectionSingers = useMemo(() => {
    let voices: string[] = [];
    return rows.map((line, index) => {
      if (line.part) voices = sectionVoices(rows, index);
      return voices;
    });
  }, [rows]);
  const voices = useMemo(() => suggestColors ? headingVoices(rows) : [], [rows, suggestColors]);
  useVoiceColorFetch(voices, beginTask);
  const { stored, dismissed } = useStoredVoiceColors(trackUri);
  const withColors = useCallback(<T extends VoiceRow>(draft: T[], names?: string[]) => {
    if (!suggestColors) return draft;
    const palette = shownVoicePalette(names ?? headingVoices(draft), voicePalette(draft), stored, dismissed);
    return applyVoicePalette(draft, palette);
  }, [suggestColors, stored, dismissed]);
  const painted = useMemo(() => withColors(rows, voices), [rows, voices, withColors]);
  const overlay = useMemo(() => colorOverlay(rows, painted), [rows, painted]);
  const colored = useMemo(() => overlay?.(lines) ?? lines, [lines, overlay]);
  const singerColors = useMemo(() => resolveSongVoices(painted.map((line, index) => {
    const voice = sectionSingers[index].indexOf(line.sungBy ?? "");
    return { section: line.part, section_singer: line.singer, voiceColors: line.voiceColors,
      sung_by: voice > 0 ? `voice-${voice + 1}` : undefined };
  })), [painted, sectionSingers]);
  // Count the whole song so a solo section in a duet keeps its singer's color.
  const multipleColors = useMemo(() => hasMultipleColors(singerColors), [singerColors]);
  const wordRgb = useCallback((index: number, singer?: string) => {
    const colors = singerColors[index];
    if (!colors || (!multipleColors && !rows[index].background)) return;
    return colors.voiceRgbs?.[sectionSingers[index].indexOf(singer ?? "")] ?? colors.lineRgb;
  }, [multipleColors, rows, singerColors, sectionSingers]);
  return { colored, withColors, singerColors, sectionSingers, wordRgb };
}
