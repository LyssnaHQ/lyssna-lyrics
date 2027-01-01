// Editor entry point. Use direct imports for playback, export and review
// so they can run before the Creator editing tools are loaded.
import type { VoiceColors } from "./voice-palette";

export interface CreatorUnit {
  text: string;
  joined: boolean;
  /** A manually inserted space takes precedence over automatic hyphen joining. */
  explicitSpace?: boolean;
  /** The editor deliberately lowercased this line opening. Draft only. */
  explicitLowercase?: boolean;
  /** The reading, split with "|" into the pieces it's sung in: 命 as "i|no|chi". */
  roman?: string;
  /** The reading came from Auto romanize, so running it again may replace it. */
  romanAuto?: boolean;
  /**
   * Whether the reading starts a new word. Japanese syllables have no
   * spaces between them, so the romanizer or the file says where words
   * break; unknown falls back to the word's own spacing.
   */
  romanSpaced?: boolean;
  /** When each reading piece after the first starts; missing ones are spread evenly. */
  romanStarts?: (number | null)[];
  start?: number;
  end?: number;
  /** Which of the section's voices sings this word, when not the line's. */
  sungBy?: string;
}

export interface CreatorLine {
  /** Explicit TTML direction. Leave unset for automatic direction. */
  direction?: "ltr" | "rtl";
  units: CreatorUnit[];
  lineTiming?: { start: number; end?: number };
  background: boolean;
  opposite: boolean;
  translation?: string;
  romanization?: string;
  /** A space typed after the last word, waiting for the next one. */
  spaceAfter?: boolean;
  /** The song section starting at this line, like "Chorus". Optional. */
  part?: string;
  /** Who sings that section, when the song has more than one artist. */
  singer?: string;
  voiceColors?: VoiceColors;
  /** Which of the section's voices sings this line; the first when unset. */
  sungBy?: string;
}

export interface Cursor {
  line: number;
  unit: number;
  /** Which piece of a split reading is being timed. */
  part?: number;
}

export {
  AUTHOR_KEYS, META_KEYS, RESERVED_META_KEYS, creatorTrackMeta, defaultMetadata, filled,
  songwriterNames, withSongwriters, withTrackMetadata, type MetaEntry, type SongMeta,
} from "./song-metadata";
export { metaProblem } from "./metadata-validation";
export type { GeniusChanges, GeniusKind } from "./genius-review";
export {
  hasKana, isSectionLine, joinHyphenated, lineDirection, runsOn,
  sectionFrom, sectionName, sectionOf, textOf, wordDirection,
} from "./creator-text";
export { keepTimings, parseText, toText } from "./draft-timings";
export {
  adjacentLine, clampCursor, clearTiming, markEnd, markLine, markNext, markStart,
  nextCursor, previousCursor, timingCursor,
} from "./timing-input";
export {
  appendWords, deletePicked, duplicateLine, editUnit, insertBlankLine,
  insertLineCopies, removeLine, removeLines, replaceMatching,
} from "./text-edits";
export { adjustSplit, mergeNext, mergeSegments, splitDetails, splitMatching, splitUnit, suggestUnitSplit } from "./unit-splits";
export { sameReadings, setUnitRoman, splitReadings } from "./reading-edits";
export { toLyrics } from "./preview-lyrics";
export { lyricsDifferForPreview } from "./preview-changes";
export {
  formatTime, hasWordRoman, hasWordTiming, lineReading, lineSpan, lineTimingOnly,
  readingSpaced, romanParts, romanPieces, timed, timedTextEdits,
} from "./line-timing";
export { clearLines, setLineFlag, shiftLines, toggleLine } from "./creator-selection";
export { breakLine, moveSpace, moveWord, moveWords, removeSpaces, toggleJoin, wordBounds } from "./word-placement";
export type { MissingLine } from "./genius-gaps";
export { fixFromGenius } from "./genius-fixes";
export { bracketsToBackground, canSeed, fromLyrics, splitBrackets } from "./import-lyrics";
export { restoreGeneratedBackgroundOrder } from "./generated-backgrounds";
export { fixSplits, splitAllWords, splitJapanese } from "./automatic-splits";
export { sectionEnd, sectionStart } from "./song-parts";
export { geniusBackgrounds, type GeniusAlignment } from "./genius-source";
export {
  addMissing, applyGeniusLyrics, applySections, fillGeniusTranslations,
  fillSectionSingers, geniusChanges, linesFromGenius, unknownSections,
} from "./genius-merge";
export { clearAll, detectLineSync, moveEdge, moveLineTiming, panUnit } from "./timing-edits";
export { moveLines, moveSectionHeading, setLineText, setSection, setSectionSinger } from "./section-edits";
export { duetsFromSingers, lineVoice, sectionVoices, setLineVoice, setUnitVoice } from "./section-voices";
