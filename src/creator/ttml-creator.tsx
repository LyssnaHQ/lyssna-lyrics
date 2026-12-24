import { readTranslation } from "../lyssna/translated-lyrics";
import { creatorPreferenceChanged } from "./preference-event";
import { assistHints, recordAssist, type DraftAssist, type AssistHints } from "./assist";
import { CreditPreview } from "./credit-preview";
import {
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  Fragment,
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, BetweenHorizontalEnd, BetweenHorizontalStart, BookmarkPlus,
  CornerDownLeft, Eraser, Layers, Link2, Merge, MessageSquare, Pencil, Replace, Space, TextSelect, TimerOff, Users,
  ChevronDown,
  ListChecks, Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileInput,
  History,
  Ellipsis,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Scissors,
  LoaderCircle,
  Send,
  Settings,
  Tags,
  Trash2,
  Type,
  Upload,
  Languages,
  Undo2,
  Wand2,
  Globe,
  X,
} from "lucide-react";
import { readHiddenShortcuts, shortcutAvailable, shortcutKey, type Shortcut } from "./creator-shortcuts";
import { IS_MAC, MODIFIER, useCreatorClock, useCreatorClockState, useCreatorEnvironment, useCreatorMenuDismiss, useCreatorTick } from "./environment";
import type { Host } from "../host";
import { diagnosticLoggingEnabled, logCreatorTiming, type DiagnosticFields } from "../diagnostics";
import type { CreatorState } from "./types";
import type { Lyrics, PlayerRequest, Track } from "./types";
import { readCreatorSongwriters } from "./current-lyrics";
import { type GeniusLink, geniusMatch, GeniusLookupError, TemporaryGeniusError } from "./genius-match";
import { normalizeIsrc } from "../spotify-track-metadata";
import { within } from "../remote-lyrics";
import { creatorSpotifyTrack, creatorTrackMeta, readCreatorTrackMetadata } from "./track-metadata";
import { parseLocalTtml } from "../local-lyrics";
import { useUploadReview } from "../first-upload-notice";
import type { SubmissionFeedback, UploadReview } from "../lyssna-submission";
import { FormatReview, useLiveFormatting } from "./format-review";
import { submissionBaseline, useSyncComparison } from "./sync-diff";
import { autoFix, FormatFailure, type FormatOptions, type FormatReport } from "./format-check";
import { applySongDraftToReview, matchesReview, resumeReviewLines, reviewMetadata, reviewTtmlWithEdits, useReviewComments, type ReviewEditor, type ReviewRevision } from "./review-editor";
import { matchingReviewLines, matchingWordQuote, type ReviewQuoteWord } from "./review-quotes";
import { resendSync } from "./submission-feedback";
import {
  dismissSubmittedDraft,
  publishDraftPreview,
  setShowsPreview,
  showLive,
  showsPreview,
} from "./ttml-working";
import { TOUR_KEY, TtmlTour } from "./ttml-tour";
import { OffsetCalibration } from "./ttml-offset-calibration";
import { normalizeSongPart, songPartKey, voicesOf } from "./song-parts";
import { boxColor, SectionSingerHeading, SectionSingers, type SingerBox } from "./section-singers";
import { applyVoicePalette, voiceKey, voicePalette } from "./voice-palette";
import { dismissSuggestions, headingVoices, learnVoiceColors, shownVoicePalette, useStoredVoiceColors, useVoiceColorFetch, type VoiceColorAnswer } from "./voice-suggestions";
import { dismissOnBackdrop } from "../backdrop";
import { SuggestionInput } from "../suggestion-input";
import {
  type CreatorLine,
  lineDirection,
  wordDirection,
  type Cursor,
  type MetaEntry,
  type SongMeta,
  AUTHOR_KEYS,
  defaultMetadata,
  withTrackMetadata,
  songwriterNames,
  applyGeniusLyrics,
  fillGeniusTranslations,
  applySections,
  fillSectionSingers,
  type GeniusKind,
  addMissing,
  bracketsToBackground,
  fixFromGenius,
  geniusChanges,
  type GeniusChanges,
  breakLine,
  clampCursor,
  clearAll,
  toLyrics,
  clearTiming,
  duplicateLine,
  duetsFromSingers,
  editUnit,
  untimedFormatTtml,
  appendWords,
  fileName,
  formatTime,
  fromLyrics,
  geniusBackgrounds,
  insertBlankLine,
  insertLineCopies,
  joinHyphenated,
  cursorAt,
  keepTimings,
  linesFromGenius,
  lyricsDifferForPreview,
  lineSpan,
  lineTimingOnly,
  adjacentLine,
  detectLineSync,
  hasWordTiming,
  markLine,
  singingAt,
  markEnd,
  markNext,
  markStart,
  mergeNext,
  mergeSegments,
  moveLines,
  moveSectionHeading,
  moveWord,
  moveWords,
  deletePicked,
  applyRomanized,
  nextCursor,
  romanizeRequest,
  readingsFrom,
  romanParts,
  romanPieces,
  sameReadings,
  splitReadings,
  timingCursor,
  setUnitRoman,
  hasWordRoman,
  parseText,
  restoreGeneratedBackgroundOrder,
  previousCursor,
  problems,
  progress,
  removeLine,
  removeSpaces,
  setLineText,
  hasJapanese,
  fixSplits,
  splitAllWords,
  splitJapanese,
  splitMatching,
  replaceMatching,
  splitUnit,
  timed,
  textOf,
  toText,
  toTtml,
  toggleJoin,
  toggleLine,
  wordBounds,
  adjustSplit,
  moveSpace,
  setLineFlag,
  shiftLines,
  clearLines,
  removeLines,
  canSeed,
  lineVoice,
  sectionEnd,
  sectionStart,
  sectionVoices,
  setLineVoice,
  setSection,
  setSectionSinger,
  setUnitVoice,
  unitVoice,
  unknownSections,
} from "./ttml-creator-model";
import { romanizeLyrics } from "../lyssna/romanization";
import { hasLyssnaSession, lyssnaAccountRequest } from "../lyssna-account";
import type { LanguageMode } from "../lyssna/language-mode";
import { creatorRomanizationKey, sameCreatorText, useCreatorRomanization } from "./romanization-view";
import { resolveSongVoices } from "../lyssna/voice-colors";
import { MetadataDialog } from "./ttml-metadata";
import { CreatorAudioFooter, CreatorPlay, CreatorSpectrogramToggle, CreatorSpeed, TtmlBar } from "./ttml-bar";
import { creatorPlaybarSelector, type CreatorPlaybarSlots } from "./playbar";
import { TtmlSpectrogram } from "./ttml-spectrogram";
import { readSpotifyBeat, snapTime, type Beat } from "./beat-tempo";
import { minimumTempoMs } from "./beat-analysis";
import { autoDetectBpmKey, maximumBeatOffset, readTimingView, saveTimingView } from "./ttml-timing-view";
import { readTimingAssistance, timingAssistanceKey, type TimingAssistance } from "./timing-assistance";
import { useRecordedWaveform } from "./recorded-waveform";
import { createPortal } from "../host-dom";
import type { RenderCreatorSettings } from "../settings-panel";
import {
  type ExportFormat,
  type WordFormat,
  EXPORT_FORMATS,
  WORD_FORMATS,
  exportLyrics,
  formatOf,
  parseWordFormat,
} from "./ttml-formats";

const FORMAT_NAMES: Record<ExportFormat | "ttml", string> = {
  ttml: "TTML",
  lrc: "LRC (lines only)",
  qrc: "QRC",
  yrc: "YRC",
  lys: "Lyricify Syllable",
  eslrc: "ESLyric",
};
import {
  type KeyAction,
  type KeyMap,
  CreatorRomanizationSelect,
  CreatorSettingsDialog,
  actionFor,
  keyLabel,
  fixSplitsLabel,
  defaultPrimaryShare,
  loadKeys,
  saveKeys,
} from "./ttml-keys";
import { automationKey, creatorAutomations, type Automation } from "./automations";
import {
  type DraftVersion,
  type SavedSong,
  addVersion,
  deleteSaves,
  hasUnsavedDraft,
  listDrafts,
  listVersions,
  loadDraft,
  newVersionDue,
  savedLabel,
  writeDraft,
} from "./ttml-saves";
import { SPLITS_KEY, cutAt, fitSplitToTiming, readLearnedSplits, suggestSplit } from "./ttml-syllables";
import {
  type MenuAction,
  type SplitChoice,
  SplitDialog,
  ReadingSplitDialog,
  GeniusReview,
  ReplaceDialog,
  type ReplaceChoice,
  WordMenu,
} from "./ttml-word-menu";

const MIN_SPEED = 0.25;
const IGNORED_GENIUS = "lyssna.ttml-ignored-genius";

function matchesSectionSeed(before: CreatorLine[], after: CreatorLine[]) {
  return before === after || (sameCreatorText(before, after) && after.every((line, i) => {
    const original = before[i];
    return line.background === original.background && line.opposite === original.opposite &&
      line.sungBy === original.sungBy && line.voiceColors === original.voiceColors &&
      line.units.every((unit, j) => unit.sungBy === original.units[j].sungBy);
  }));
}

async function alignGeniusLyrics(lines: CreatorLine[], genius: string) {
  // Remote alignment expects complete ranges. Keep an in-progress line tap local.
  if (!hasLyssnaSession() || lines.some(line => line.lineTiming && line.lineTiming.end === undefined))
    return applyGeniusLyrics(lines, genius);
  const response = await lyssnaAccountRequest("/v1/genius/align", {
    mode: "lyrics", genius_text: genius,
    lines: lines.map(({ units, sungBy, lineTiming, ...line }) => ({
      ...line, sung_by: sungBy, line_timing: lineTiming,
      units: units.map(({ sungBy, explicitSpace, ...unit }) => ({ ...unit, sung_by: sungBy, explicit_space: explicitSpace })),
    })),
  });
  if (!response?.ok) return applyGeniusLyrics(lines, genius);
  type Unit = CreatorLine["units"][number] & { sung_by?: string; explicit_space?: boolean };
  type Line = Omit<CreatorLine, "units"> & { units: Unit[]; sung_by?: string; line_timing?: CreatorLine["lineTiming"] };
  const proposal: { changed: boolean; lines: Line[]; voice_colors?: VoiceColorAnswer } = await response.json();
  learnVoiceColors(proposal.voice_colors);
  if (!proposal.changed) return;
  const original = lines.flatMap(line => line.units);
  const proposed = proposal.lines.flatMap(line => line.units);
  if (!proposal.lines.length || original.length !== proposed.length || original.some((unit, i) =>
    unit.start !== proposed[i].start || unit.end !== proposed[i].end)) return applyGeniusLyrics(lines, genius);
  return proposal.lines.map(({ units, sung_by, line_timing, ...line }) => ({
    ...line, background: !!line.background, opposite: !!line.opposite, sungBy: sung_by, lineTiming: line_timing,
    units: units.map(({ sung_by, explicit_space, ...unit }) => ({ ...unit, sungBy: sung_by, explicitSpace: explicit_space })),
  }));
}
const MAX_SPEED = 1.5;
const clampSpeed = (value: number) =>
  Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(value * 20) / 20));
const AUTO_SPLIT_KEY = "lyssna.ttml-auto-split-new-drafts";
const SPECTROGRAM_KEY = "lyssna.ttml-spectrogram";
const SYNC_ROMAN_KEY = "lyssna.ttml-sync-roman";
const GLIDE_MS = 550;
const OFFSET_KEY = "lyssna.ttml-offset";
const CLASSIC_KEY = "lyssna.ttml-classic-tabs";
const PREDICT_AFTER_PAUSE_KEY = "lyssna.ttml-predict-after-pause";
const SUGGEST_DUET_KEY = "lyssna.ttml-suggest-duet";
const PRIMARY_SHARE_KEY = "lyssna.ttml-duet-primary-share";
const REPLAY_ON_DOUBLE_CLICK_KEY = "lyssna.ttml-replay-on-double-click";
const WORD_ROMAN_KEY = "lyssna.ttml-word-roman";
const SHOW_FIX_SPLITS_KEY = "lyssna.ttml-show-fix-ing-splits";
type Tab = "write" | "sync" | "preview";
const HISTORY_LIMIT = 200;
const WINDOWED_DRAFT_LINES = 24;
const WAVEFORM_BUCKETS = 2400;
const shortcutFields = "input, textarea, select, [role='combobox'], [contenteditable]:not([contenteditable='false'])";
const editShortcutOverlays = ".lyrics-settings-backdrop, .ttml-recording-popover, .review-panel, .review-resize-handle";
const shortcutOverlays = `${editShortcutOverlays}, .ttml-spectrum-menu`;

function selectedLineIndexes(lines: CreatorLine[], picked: ReadonlySet<number>, active: number) {
  const indexes = [...picked].filter((index) => lines[index]).sort((a, b) => a - b);
  return indexes.length ? indexes : lines[active] ? [active] : [];
}

const ESTIMATED_ROW_HEIGHT = 72;

// Flex lays separate syllables out in the line's direction. Give a split
// word its own direction when its script differs from its surroundings.
function renderUnits(line: CreatorLine, render: (unit: CreatorLine["units"][number], index: number) => ReactNode) {
  const direction = lineDirection(line);
  const nodes: ReactNode[] = [];
  for (let start = 0; start < line.units.length;) {
    const { end } = wordBounds(line.units, start);
    const pieces = line.units.slice(start, end);
    const dir = pieces.length > 1 ? wordDirection(pieces.map(piece => piece.text).join("")) : direction;
    if (dir === direction) {
      for (let i = start; i < end; i++) nodes.push(render(line.units[i], i));
    } else {
      nodes.push(<span key={start} className="ttml-split-run" dir={dir}>
        {pieces.map((piece, i) => render(piece, start + i))}
      </span>);
    }
    start = end;
  }
  return nodes;
}
const VOICE_CLASS = ["", " sung-second", " sung-third"];
const WORD_VOICE_CLASS = [" sung-first", " sung-second", " sung-third"];
const voiceColorStyle = (rgb?: string) => rgb ? { "--ttml-voice-rgb": rgb } as CSSProperties : undefined;
const SECTION_NAMES = ["Intro", "Verse", "Pre-Chorus", "Chorus", "Post-Chorus", "Hook", "Bridge",
  "Breakdown", "Interlude", "Instrumental", "Pre-Drop", "Drop", "Post-Drop", "Outro", "Non-Lyrical Vocals"];

type DraftHistory = {
  assist?: DraftAssist;
  lines: CreatorLine[];
  timingCursor?: Cursor;
  structure?: boolean;
  draft?: { assist?: DraftAssist; text: string; metadata?: MetaEntry[]; appleOriginal?: Lyrics["appleOriginal"] };
};

type LineDrag = { kind: "line"; line: number; selected: ReadonlySet<number>; sections: ReadonlySet<number> };
type Drag = LineDrag | { kind: "heading"; line: number } | { kind: "word" | "space"; at: Cursor; group?: Cursor[] };

const firstHalf = (event: ReactDragEvent, vertical: boolean) => {
  const box = event.currentTarget.getBoundingClientRect();
  return vertical
    ? event.clientY < box.top + box.height / 2
    : (event.clientX < box.left + box.width / 2) !== event.currentTarget.matches(":dir(rtl)");
};

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    creatorPreferenceChanged();
  } catch {
    // Private storage is a convenience; settings still apply this session.
  }
}

const AUTHOR_KEY = "lyssna.ttml-author";
const loadAuthor = (): MetaEntry[] => {
  try {
    const author = JSON.parse(readStorage(AUTHOR_KEY) ?? "[]");
    return Array.isArray(author) ? author : [];
  } catch {
    return [];
  }
};
const contentOf = (
  lines: CreatorLine[],
  text: string,
  metadata: MetaEntry[] | undefined,
) => JSON.stringify({ lines, text, metadata });

const serializedLines = new WeakMap<CreatorLine, string>();
function serializedLine(line: CreatorLine) {
  let text = serializedLines.get(line);
  if (text === undefined) {
    text = JSON.stringify(line);
    serializedLines.set(line, text);
  }
  return text;
}

function sameDraftLines(left: CreatorLine[], right: CreatorLine[]) {
  return left === right || (left.length === right.length &&
    left.every((line, index) => line === right[index] ||
      serializedLine(line) === serializedLine(right[index])));
}

function readRowTiming(line: CreatorLine) {
  const times = new Set<number>();
  if (line.lineTiming && !line.units.every(timed)) {
    times.add(line.lineTiming.start);
    if (line.lineTiming.end !== undefined) times.add(line.lineTiming.end);
  }
  const readings = line.units.map(unit => {
    if (unit.start !== undefined) times.add(unit.start);
    if (unit.end !== undefined) times.add(unit.end);
    const parts = unit.roman ? romanParts(unit) : [];
    const timings = parts.length > 1 ? romanPieces(unit) : [];
    for (const { start, end } of timings) {
      times.add(start);
      times.add(end);
    }
    return { parts, timings };
  });
  return { span: lineSpan(line), readings, times };
}

const TimePill = memo(function TimePill({ ms, end }: { ms?: number; end?: boolean }) {
  return (
    <span
      className={`ttml-pill${end ? " end" : ""}${ms === undefined ? " empty" : ""}`}
    >
      {ms === undefined ? "--:--.---" : formatTime(ms)}
    </span>
  );
});

function CreatorTime({ playing }: { playing: boolean }) {
  const position = useCreatorClock(playing, 0, { frameInterval: 50 });
  return <span className="ttml-time">{formatTime(position)}</span>;
}

function CreatorPreview({ lyrics, playing, offset, tapOffset, track, render }: {
  lyrics: Lyrics; playing: boolean; offset: number; tapOffset: number; track: Track;
  render: (lyrics: Lyrics, position: number, track: Track) => ReactNode;
}) {
  const position = useCreatorClock(playing, offset, { tapOffset });
  return render(lyrics, position, track);
}

export function TtmlCreator({
  automationAllowed,
  waiting,
  manualSong,
  onAutoFetch,
  host,
  state,
  onPlayer,
  onToggle,
  onSpeed,
  onApply,
  onSubmit,
  onSubmitted,
  onResetToSource,
  onParse,
  notify,
  renderPreview,
  renderSettings,
  barSlot,
  playbar,
  onClose,
  reviewEditor,
  instrumentalAction,
  localIsrc,
  draftPreview = false,
}: {
  automationAllowed: boolean;
  waiting: boolean;
  manualSong?: string;
  onAutoFetch: () => void;
  host: Host;
  state: CreatorState;
  onPlayer: (request: PlayerRequest) => void;
  onToggle: () => void;
  onSpeed: (rate: number) => Promise<void>;
  onApply: (track: Track, filename: string, ttml: string) => Promise<boolean>;
  onSubmit: (track: Track, ttml: string, review: UploadReview, appleOriginal?: Lyrics["appleOriginal"], format?: FormatOptions, assist?: AssistHints) => Promise<SubmissionFeedback | undefined>;
  onSubmitted: (feedback: SubmissionFeedback, closeEditor?: boolean) => void;
  onResetToSource: (track: Track) => Promise<Lyrics | undefined>;
  onParse: (
    filename: string,
    contents: string,
    song?: Track,
  ) => Promise<Lyrics>;
  notify: (message: string, error?: boolean) => void;
  renderPreview?: (lyrics: Lyrics, position: number, track: Track) => ReactNode;
  renderSettings: RenderCreatorSettings;
  barSlot?: HTMLElement | null;
  playbar?: CreatorPlaybarSlots;
  onClose?: () => void;
  instrumentalAction?: ReactNode;
  reviewEditor: ReviewEditor;
  localIsrc?: string;
  draftPreview?: boolean;
}) {
  const { root, portal, view: window, editorScale, waveform, spectrumAudioUri, spectrumKey, recordedAudioMs, findTempos, playClip, recording,
    replayAvailable, replayCaptured, openAudio, read: readTime, seekRevision } = useCreatorEnvironment();
  const document = window.document;
  const focused = () => (root.getRootNode() as Document | ShadowRoot).activeElement;
  const playing = state.playback.item;
  const [touring, setTouring] = useState(false);
  const [hiddenShortcuts, setHiddenShortcuts] = useState(() => readHiddenShortcuts(readStorage(shortcutKey)));
  const [showAll, setShowAll] = useState(false);
  const showShortcut = useCallback((id: Shortcut) => shortcutAvailable(id) && (touring || showAll || !hiddenShortcuts.has(id)),
    [touring, showAll, hiddenShortcuts]);
  const pendingReview = useSyncExternalStore(reviewEditor.subscribe, reviewEditor.request);
  const [track, setTrack] = useState<Track | undefined>(playing);
  const trackUri = track?.uri;
  const automate = automationAllowed || (!!manualSong && manualSong === trackUri);
  const trackId = track?.id;
  const trackDuration = track?.duration_ms ?? 0;
  const [autoDetectBpm, setAutoDetectBpm] = useState(() => readStorage(autoDetectBpmKey) !== "0");
  const savedBeat = useMemo(() => trackUri ? readTimingView(trackUri).beat : undefined, [trackUri]);
  const [beatEdit, setBeatEdit] = useState<{ uri: string; beat?: Beat }>();
  const [detectedBeat, setDetectedBeat] = useState<{ uri: string; beat: Beat; audioSource?: string }>();
  const beatEdited = !!beatEdit && beatEdit.uri === trackUri;
  const autoBeat = autoDetectBpm && detectedBeat?.uri === trackUri ? detectedBeat?.beat : undefined;
  const beat = beatEdited ? beatEdit?.beat : savedBeat ?? autoBeat;
  const changeBeat = useCallback((next?: Beat) => {
    if (!trackUri) return;
    const beat = next && { bpm: Math.round(next.bpm * 1000) / 1000,
      offsetMs: Math.max(-maximumBeatOffset, Math.min(maximumBeatOffset, Math.round(next.offsetMs))) };
    setBeatEdit({ uri: trackUri, beat });
    saveTimingView(trackUri, { beat });
  }, [trackUri]);
  const [beatDivision, setBeatDivision] = useState(() => {
    const stored = Number(readStorage("lyssna.ttml-spectrum-division"));
    return [1, 2, 3, 4].includes(stored) ? stored : 2;
  });
  const changeBeatDivision = useCallback((next: number) => {
    setBeatDivision(next);
    writeStorage("lyssna.ttml-spectrum-division", String(next));
  }, []);
  const [reviewEdit, setReviewEdit] = useState<ReviewRevision & {
    songId?: string;
    uri: string; baseline: string; ttml: string; lyrics: Lyrics; lines: CreatorLine[]; entries: MetaEntry[];
  }>();
  const [draftReview, setDraftReview] = useState<ReviewRevision>();
  const activeReview = reviewEdit?.uri === track?.uri ? reviewEdit : undefined;
  const revisionToResend = draftReview?.submitterId ? draftReview : undefined;
  const commentOnQuote = useReviewComments(reviewEditor, track?.uri, activeReview);
  const reviewing = !!activeReview || !!pendingReview;
  const [suggestDuet, setSuggestDuet] = useState(() => readStorage(SUGGEST_DUET_KEY) !== "0");
  const [primaryShare, setPrimaryShare] = useState(() => {
    const value = Number(readStorage(PRIMARY_SHARE_KEY) ?? defaultPrimaryShare);
    return Number.isInteger(value) && value >= 0 && value <= 100 ? value : defaultPrimaryShare;
  });
  const [autoSplit, setAutoSplit] = useState(() => readStorage(AUTO_SPLIT_KEY) !== "0");
  const [automation, setAutomation] = useState(() => Object.fromEntries(creatorAutomations.map(([key]) =>
    [key, readStorage(automationKey(key)) !== "0"])) as Record<Automation, boolean>);
  // Reset belongs to this draft. Keep the user's automation preferences intact.
  const [resettingSource, setResettingSource] = useState(false);
  const [draftAutomation, setDraftAutomation] = useState<{ uri: string; paused: boolean }>();
  // A one-session choice must never become a saved pause on the draft.
  const draftPaused = !draftAutomation || draftAutomation.uri !== trackUri || draftAutomation.paused;
  const automationPaused = !automate || draftPaused;
  const [pendingTasks, setPendingTasks] = useState(0);
  const beginTask = useCallback(() => {
    setPendingTasks(count => count + 1);
    let pending = true;
    return () => {
      if (!pending) return;
      pending = false;
      setPendingTasks(count => count - 1);
    };
  }, []);
  // Keep the draft loader stable when preferences change during an edit.
  const joinEnabled = useRef(automation.hyphens);
  joinEnabled.current = !automationPaused && automation.hyphens;
  const joinWords = useCallback((input: CreatorLine[]) => joinEnabled.current ? joinHyphenated(input) : input, []);
  const [learned, setLearned] = useState(readLearnedSplits);
  const [assist, setAssist] = useState<DraftAssist>();
  const record = useCallback((features: DraftAssist["features"], page?: DraftAssist["genius"]) =>
    setAssist(previous => recordAssist(previous, features, page)), []);
  const splitSyllables = useCallback((draft: CreatorLine[]) =>
    splitAllWords(draft, learned),
  [learned]);
  const matchRef = useRef<{ uri: string; code?: string; match: Promise<ReturnType<typeof geniusMatch>> }>(undefined);
  const matchFor = useCallback((song: Track) => {
    const code = normalizeIsrc(song.spotify?.isrc) ?? (song.is_local && song.uri === playing?.uri ? normalizeIsrc(localIsrc) : undefined);
    if (matchRef.current?.uri === song.uri && matchRef.current.code === code) return matchRef.current.match;
    const match = (async () => {
      const isrc = code ?? (song.is_local ? undefined : await within(host.lookupIsrc(song.id), 4500));
      return geniusMatch(song, isrc);
    })();
    matchRef.current = { uri: song.uri, code, match };
    return match;
  }, [host, localIsrc, playing?.uri]);
  const geniusRequest = useRef<{ match: Promise<ReturnType<typeof geniusMatch>>; text: Promise<{ found: string; page?: DraftAssist["genius"] }> }>(undefined);
  const fetchGenius = useCallback((song: Track) => {
    const cached = geniusRequest.current;
    const matchPromise = matchFor(song);
    if (cached?.match === matchPromise) return cached.text;
    // Share in-flight work, but let the next pull see corrections made elsewhere.
    const request = matchPromise.then(match => match.lookup("lyrics")).then(answer => ({ found: answer.text!, page: answer.song })).finally(() => {
      if (geniusRequest.current?.text === request) geniusRequest.current = undefined;
    });
    geniusRequest.current = { match: matchPromise, text: request };
    return request;
  }, [matchFor]);
  useEffect(() => {
    if (!track && playing) setTrack(playing);
  }, [track, playing]);
  const [catalogueMetadata, setCatalogueMetadata] = useState<{ uri: string; fields: Partial<SongMeta> }>();
  // Lyrics preview keeps this editing session mounted. Let its lookups
  // finish once, even if the editor controls are temporarily hidden.
  useEffect(() => {
    if (!track || automationPaused || reviewing) return;
    let active = true;
    const uri = track.uri;
    const save = (fields: Partial<SongMeta>) => {
      if (!active) return;
      setCatalogueMetadata(previous => ({ uri, fields: { ...(previous?.uri === uri ? previous.fields : {}), ...fields } }));
    };
    const finish = beginTask();
    const metadata = readCreatorTrackMetadata(host, track).then(save);
    const writers = readCreatorSongwriters(host, creatorSpotifyTrack(track), track.duration_ms).then(songwriters => {
      if (songwriters?.length) save({ songwriters });
    });
    void Promise.allSettled([metadata, writers]).then(finish);
    return () => { active = false; finish(); };
  }, [host, track, reviewing, automationPaused, beginTask]);

  const [lines, setLinesRaw] = useState<CreatorLine[]>([]);
  const [lineSync, setLineSync] = useState(false);
  const initialDraft = useRef<{ uri: string; lines: CreatorLine[]; stored: boolean }>(undefined);
  const sectionSeed = useRef<{
    uri: string; lines: CreatorLine[]; text: string; automatic: boolean;
    retryAt?: number; request?: ReturnType<typeof fetchGenius>;
  }>(undefined);
  const linesRef = useRef(lines);
  const replaceLines = useCallback((next: CreatorLine[], mode?: "detect") => {
    // Detect on load only. Clearing the last timestamp must not change the user's tool.
    if (mode === "detect") setLineSync(detectLineSync(next));
    linesRef.current = next;
    setLinesRaw(next);
  }, []);
  const [text, setText] = useState("");
  const [textMode, setTextMode] = useState(false);
  // Only run at the point lyrics first enter a new draft. Restores, reviews,
  // subsequent text edits and resetting to the original source stay exact.
  const prepareNewDraft = useCallback((input: CreatorLine[]) => {
    const draft = joinWords(input);
    const initial = initialDraft.current;
    if (automationPaused || !autoSplit || reviewing || draftPreview || !initial || initial.stored ||
        initial.uri !== track?.uri || initial.lines.length || linesRef.current.length) return draft;
    try {
      const next = splitSyllables(draft);
      if (next !== draft) record(["auto_split"]);
      return next;
    } catch (error) {
      console.error("[Lyssna Lyrics] Could not split syllables:", error);
      return draft;
    }
  }, [automationPaused, autoSplit, reviewing, draftPreview, track?.uri, splitSyllables, joinWords]);
  const [romanizationMode, setRomanizationMode] = useState<LanguageMode>(() => {
    const mode = readStorage(creatorRomanizationKey);
    return mode === "inline" || mode === "replace" ? mode : "off";
  });
  const textLocked = romanizationMode !== "off" && !textMode && lines.length > 0;
  const lockText = useRef(textLocked);
  lockText.current = textLocked;
  const displayedReadings = useCreatorRomanization(lines, textLocked, state.settings.romaji_as_written);
  const geniusTextDraft = useRef<{ uri: string; text: string; lines: CreatorLine[] }>(undefined);
  const [cursor, setCursor] = useState<Cursor>({ line: 0, unit: 0 });
  const manualTimingCursor = useRef<Cursor | undefined>(undefined);
  const stateRef = useRef({ lines, cursor });
  stateRef.current = { lines, cursor };
  const scrolledAt = useRef(0);
  const timingScrollFromLine = useRef<number | undefined>(undefined);
  const previewReturn = useRef<"position" | "centering" | undefined>("position");
  const history = useRef<{ past: DraftHistory[]; future: DraftHistory[] }>({
    past: [],
    future: [],
  });
  const [offset, setOffset] = useState(
    () => Number(readStorage(OFFSET_KEY)) || 0,
  );
  const [offsetCleared, setOffsetCleared] = useState(false);
  const changeOffset = (value: number) => {
    const next = Math.max(-2000, Math.min(2000, value));
    setOffsetCleared(false);
    setOffset(next);
    writeStorage(OFFSET_KEY, String(next));
  };
  const [calibrating, setCalibrating] = useState(false);
  const isPlaying = state.playback.is_playing;
  const here = !!track && playing?.uri === track.uri;
  const importedTempo = !!trackUri && spectrumAudioUri === trackUri;
  // Retry an unsuccessful search as a recording grows, without reanalyzing every saved second.
  const recordedTempoStep = !importedTempo && recordedAudioMs >= minimumTempoMs
    ? 1 + Math.floor(Math.log2(recordedAudioMs / minimumTempoMs)) : 0;
  const tempoAudioSource = importedTempo ? spectrumKey : recordedTempoStep ? "recorded" : undefined;
  const audioBeatApplied = !!tempoAudioSource && detectedBeat?.uri === trackUri && detectedBeat?.audioSource === tempoAudioSource;
  useEffect(() => {
    if (automationPaused || !autoDetectBpm || !here || !trackUri || !trackId || savedBeat || beatEdited || audioBeatApplied) return;
    const controller = new AbortController();
    const { signal } = controller;
    const detect = async () => {
      const result = tempoAudioSource ? await findTempos(trackUri, trackDuration, undefined, signal).catch(() => undefined) : undefined;
      if (signal.aborted) return;
      const audioBeat = result?.candidates[0];
      const analysis = audioBeat ? undefined : await host.analysis(trackId);
      if (signal.aborted) return;

      const chosen = audioBeat ?? readSpotifyBeat(analysis?.track?.tempo, analysis?.beats);
      if (!chosen) return;
      setDetectedBeat(previous => !audioBeat && previous?.uri === trackUri ? previous : {
        uri: trackUri,
        beat: { bpm: chosen.bpm, offsetMs: chosen.offsetMs },
        audioSource: audioBeat ? tempoAudioSource : undefined,
      });
    };
    const finish = beginTask();
    void detect().then(finish, finish);
    return () => { controller.abort(); finish(); };
  }, [automationPaused, beginTask, audioBeatApplied, autoDetectBpm, beatEdited, findTempos, here, host, recordedTempoStep, savedBeat,
    tempoAudioSource, trackDuration, trackId, trackUri]);
  const heard = state.settings.lyric_offset_ms;
  const timingByLine = useRef(new WeakMap<CreatorLine, ReturnType<typeof readRowTiming>>());
  // Only timing boundaries change editor rows. The playhead, elapsed time,
  // and inline preview use the full clock.
  const rowTiming = useMemo(() => {
    const times = new Set<number>();
    const spans: ReturnType<typeof lineSpan>[] = [];
    const readings: ReturnType<typeof readRowTiming>["readings"][] = [];
    for (const line of lines) {
      let row = timingByLine.current.get(line);
      if (!row) {
        row = readRowTiming(line);
        timingByLine.current.set(line, row);
      }
      spans.push(row.span);
      readings.push(row.readings);
      for (const time of row.times) times.add(time);
    }
    return { spans, readings, boundaries: [...times].sort((left, right) => left - right) };
  }, [lines]);
  const sectionSingers = useMemo(() => {
    let voices: string[] = [];
    return lines.map((line, index) => {
      if (line.part) voices = sectionVoices(lines, index);
      return voices;
    });
  }, [lines]);
  const suggestColors = !automationPaused && automation.colors && !reviewing && !draftReview;
  const voices = useMemo(() => suggestColors ? headingVoices(lines) : [], [lines, suggestColors]);
  useVoiceColorFetch(voices, beginTask);
  const { stored, dismissed } = useStoredVoiceColors(trackUri);
  const withColors = useCallback((draft: CreatorLine[]) => !suggestColors ? draft : applyVoicePalette(draft,
    shownVoicePalette(headingVoices(draft), voicePalette(draft), stored, dismissed)), [suggestColors, stored, dismissed]);
  const colored = useMemo(() => withColors(lines), [lines, withColors]);
  const singerColors = useMemo(() => resolveSongVoices(colored.map((line, index) => {
    const voice = sectionSingers[index].indexOf(line.sungBy ?? "");
    return { section: line.part, section_singer: line.singer, voiceColors: line.voiceColors,
      sung_by: voice > 0 ? `voice-${voice + 1}` : undefined };
  })), [colored, sectionSingers]);
  // Count the whole song so a solo section in a duet keeps its singer's color.
  const multipleColors = useMemo(() => new Set(singerColors.flatMap(
    line => line.headingVoices?.map(voice => voice.rgb) ?? [],
  )).size > 1, [singerColors]);
  const wordRgb = useCallback((index: number, singer?: string) => {
    const colors = singerColors[index];
    if (!colors || (!multipleColors && !lines[index].background)) return;
    return colors.voiceRgbs?.[sectionSingers[index].indexOf(singer ?? "")] ?? colors.lineRgb;
  }, [multipleColors, lines, singerColors, sectionSingers]);
  const read = useCallback((at?: number, timing?: DiagnosticFields) => readTime(at, timing) + heard, [readTime, heard]);
  const rate = state.playback_rate;

  const [savedAt, setSavedAt] = useState<number | undefined>();
  // The content last written for `uri`, so loading or seeding a song is not
  // mistaken for an edit and only real changes get a new save time.
  const [metadata, setMetadata] = useState<MetaEntry[] | undefined>();
  const [appleOriginal, setAppleOriginal] = useState<Lyrics["appleOriginal"]>();
  const saved = useRef({ uri: "", content: "", loading: false, appleOriginal, review: draftReview, automationPaused });
  const current = useRef({ uri: "", lines, text, metadata, assist, appleOriginal, review: draftReview, automationPaused });
  const versions = useRef<{ at?: number; changed: boolean }>({
    changed: false,
  });
  const snapshot = useCallback((leaving: boolean) => {
    const { uri, lines, text, metadata, assist, appleOriginal } = current.current;
    const now = Date.now();
    if (
      !uri ||
      !versions.current.changed ||
      !newVersionDue(versions.current.at, now, leaving)
    )
      return;
    versions.current = { at: now, changed: false };
    void addVersion({ uri, savedAt: now, lines, text, metadata, assist, appleOriginal }).catch(
      () => {},
    );
  }, []);
  const pendingSave = useRef<{ song: Track; timer: number }>(undefined);
  const failedSave = useRef<string | undefined>(undefined);
  const [saveError, setSaveError] = useState(false);
  const flushDraft = useCallback((updateStatus = true) => {
    const pending = pendingSave.current;
    if (!pending) return;
    pendingSave.current = undefined;
    window.clearTimeout(pending.timer);
    const { uri, lines, text, metadata, assist, appleOriginal, review, automationPaused } = current.current;
    if (uri !== pending.song.uri || saved.current.uri !== uri) return;
    const content = contentOf(lines, text, metadata);
    if (!hasUnsavedDraft(uri) && saved.current.content === content && saved.current.appleOriginal === appleOriginal && saved.current.review === review &&
        saved.current.automationPaused === automationPaused) return;
    versions.current.changed = true;
    const now = Date.now();
    const draft = lines.length || text.trim() ? { lines, text, metadata, assist, appleOriginal, review,
      automationPaused: automationPaused || undefined, savedAt: now, song: pending.song } : null;
    if (!writeDraft(uri, draft)) {
      if (updateStatus) { setSavedAt(undefined); setSaveError(true); }
      if (failedSave.current !== uri) notify("Couldn't save this draft. Free up storage and export your work before closing.", true);
      failedSave.current = uri;
      return;
    }
    failedSave.current = undefined;
    Object.assign(saved.current, { content, appleOriginal, review, automationPaused });
    if (updateStatus) { setSavedAt(draft ? now : undefined); setSaveError(false); }
    if (!draft) return;
    return now;
  }, [window]);

  useEffect(() => {
    if (!track) return;
    const draft = loadDraft(track.uri);
    failedSave.current = hasUnsavedDraft(track.uri) ? track.uri : undefined;
    setSaveError(!!failedSave.current);
    const paused = !!draft?.automationPaused;
    setDraftAutomation({ uri: track.uri, paused });
    const raw = draft?.lines ?? [];
    const loaded = automate && !paused && automation.hyphens ? joinHyphenated(raw) : raw;
    previewReturn.current = "position";
    setDraftReview(draft?.review);
    setReviewEdit(undefined);
    geniusTextDraft.current = undefined;
    initialDraft.current = { uri: track.uri, lines: loaded, stored: !!draft };
    sectionSeed.current = draft && !paused && !draft.review && loaded.some(line => line.part && !line.singer)
      ? { uri: track.uri, lines: loaded, text: draft.text, automatic: false } : undefined;
    replaceLines(loaded, "detect");
    setText(draft?.text ?? "");
    setMetadata(draft?.metadata);
    setAssist(draft?.assist);
    setAppleOriginal(draft?.appleOriginal);
    setSavedAt(draft?.savedAt);
    saved.current = {
      uri: track.uri,
      content: contentOf(
        draft?.lines ?? [],
        draft?.text ?? "",
        draft?.metadata,
      ),
      loading: true,
      appleOriginal: draft?.appleOriginal,
      review: draft?.review,
      automationPaused: paused,
    };
    versions.current = { changed: false };
    // Opening at the song's position keeps a line picked elsewhere, such
    // as one clicked in the Lyrics page preview.
    setCursor(cursorAt(loaded, read()));
    history.current = { past: [], future: [] };
    setTextMode(false);
    return () => { flushDraft(false); snapshot(true); };
  }, [track, flushDraft, snapshot, replaceLines, joinWords, waiting]);

  useEffect(() => {
    const leave = () => { flushDraft(false); snapshot(true); };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [window, flushDraft, snapshot]);

  const editedFor = useRef<string | undefined>(undefined);
  const sourceLyrics = state.lyrics && canSeed(state.lyrics) ? state.lyrics : undefined;
  useEffect(() => {
    const draft = initialDraft.current;
    const lyrics = sourceLyrics;
    if (automationPaused || !track || !here || draftPreview || reviewing || textMode || !lyrics || state.lyrics_uri !== track.uri ||
        !draft?.stored || draft.uri !== track.uri || draft.lines !== lines || linesRef.current !== lines) return;
    const restored = restoreGeneratedBackgroundOrder(lines, lyrics);
    if (restored === lines) return;
    const seed = sectionSeed.current;
    if (seed?.lines === lines) {
      seed.lines = restored;
      if (seed.text === toText(lines)) seed.text = toText(restored);
    }
    draft.lines = restored;
    replaceLines(restored);
    setText(previous => previous === toText(lines) ? toText(restored) : previous);
    setCursor(at => clampCursor(restored, { ...at, line: restored.indexOf(lines[at.line]) }));
  }, [automationPaused, draftPreview, here, lines, replaceLines, reviewing, sourceLyrics, state.lyrics_uri, textMode, track]);
  useEffect(() => {
    const lyrics = sourceLyrics;
    if (
      !track ||
      !here ||
      draftPreview ||
      reviewing ||
      editedFor.current === track.uri ||
      resettingSource || waiting || draftPaused || !automation.lyrics ||
      state.lyrics_uri !== track.uri ||
      !lyrics?.lines.length ||
      lyrics.instrumental
    )
      return;
    if (lines.length || text.trim() || loadDraft(track.uri)) return;
    const seeded = automate ? prepareNewDraft(fromLyrics(lyrics)) : fromLyrics(lyrics, { preserveSpans: true });
    if (!seeded.length) return;
    const seededText = toText(seeded);
    initialDraft.current = { uri: track.uri, lines: seeded, stored: false };
    sectionSeed.current = automate ? { uri: track.uri, lines: seeded, text: seededText, automatic: true } : undefined;
    replaceLines(seeded, "detect");
    setAppleOriginal(lyrics.appleOriginal);
    setCursor(cursorAt(seeded, read()));
    setText(seededText);
    saved.current.content = contentOf(seeded, seededText, metadata);
    saved.current.appleOriginal = lyrics.appleOriginal;
  }, [
    track,
    here,
    draftPreview,
    prepareNewDraft,
    resettingSource, waiting, draftPaused, automate, automation.lyrics,
    reviewing,
    sourceLyrics,
    state.lyrics_uri,
    lines.length,
    text,
    metadata,
    replaceLines,
  ]);

  useEffect(() => {
    if (!track || waiting) return;
    current.current = { uri: track.uri, lines, text, metadata, assist, appleOriginal, review: draftReview, automationPaused: draftPaused };
    // The load above ran in this same commit; these are the previous song's.
    if (saved.current.loading) {
      saved.current.loading = false;
      return;
    }
    if (pendingSave.current) window.clearTimeout(pendingSave.current.timer);
    // Batch quick timing taps before serializing the draft to local storage.
    pendingSave.current = { song: track, timer: window.setTimeout(() => {
      if (flushDraft()) snapshot(false);
    }, 180) };
  }, [track, waiting, lines, text, metadata, assist, appleOriginal, draftReview, draftPaused, window, flushDraft, snapshot]);

  useEffect(() => {
    const seed = sectionSeed.current;
    if (resettingSource || automationPaused || !track || draftPreview || reviewing || textMode || !seed || seed.uri !== track.uri ||
        seed.text !== text || !lines.length || linesRef.current !== lines) return;
    const existing = lines.some(line => line.part);
    if (existing ? !automation.singers || !lines.some(line => line.part && !line.singer) : !automation.sections) return;
    let active = true;
    const finish = beginTask();
    let retry: number | undefined;
    const retryLoad = () => {
      retry = undefined;
      if (ready()) load();
      else finish();
    };
    const ready = () => active && root.isConnected && sectionSeed.current === seed &&
      current.current.uri === seed.uri && current.current.text === seed.text &&
      linesRef.current === lines && !reviewEditor.request();
    // Preview suspends applying edits. Retain the response on this seed
    // so returning to the same draft can use it without another request.
    const load = () => void (seed.request ??= fetchGenius(track)).then(({ found, page }) => {
      if (!ready()) return;
      const draft = current.current;
      sectionSeed.current = undefined;
      // Timing taps replace the array while Genius is loading. Align against
      // the latest timings, but never replace edited lyrics or vocal roles.
      if (!matchesSectionSeed(seed.lines, lines)) return;
      let tagged = existing ? fillSectionSingers(lines, found, track.artists, suggestDuet, primaryShare)
        : applySections(lines, found, automation.singers);
      if (!tagged) return;
      if (!existing && automation.singers) tagged = duetsFromSingers(tagged, track.artists, suggestDuet, primaryShare);
      // A saved draft may also contain unfinished edits in the text pane.
      const taggedText = existing && text !== toText(lines) ? text : toText(tagged);
      if (seed.automatic && saved.current.content === contentOf(lines, text, draft.metadata)) {
        saved.current.content = contentOf(tagged, taggedText, draft.metadata);
      }
      if (!seed.automatic || lines !== seed.lines) {
        history.current.past = [...history.current.past.slice(-HISTORY_LIMIT), {
          lines, draft: { text, metadata: draft.metadata, assist: draft.assist, appleOriginal: draft.appleOriginal },
        }];
        history.current.future = [];
      }
      record(automation.singers ? ["genius_sections", "genius_voices"] : ["genius_sections"], page);
      replaceLines(tagged);
      setText(taggedText);
    }, error => {
      if (!ready()) return;
      const temporary = error instanceof TemporaryGeniusError || error instanceof TypeError || error?.name === "TimeoutError";
      if (temporary && !seed.retryAt) {
        seed.request = undefined;
        seed.retryAt = Date.now() + 1500;
        retry = window.setTimeout(retryLoad, 1500);
        return;
      }
      sectionSeed.current = undefined;
      if (temporary)
        notify("Genius is unavailable. Retry later with Genius > Sections from Genius.", true);
    }).catch(() => {
      if (active && current.current.uri === seed.uri)
        notify("Couldn't apply Genius sections. Your draft is unchanged.", true);
    }).finally(() => { if (retry === undefined) finish(); });
    // Timing edits restart this effect. Keep one retry deadline per draft.
    const delay = (seed.retryAt ?? 0) - Date.now();
    if (delay > 0) retry = window.setTimeout(retryLoad, delay);
    else load();
    return () => { active = false; window.clearTimeout(retry); finish(); };
  }, [resettingSource, draftAutomation, automationPaused, beginTask, track, draftPreview, reviewing, textMode, lines, text, fetchGenius, reviewEditor, replaceLines, root,
    automation.sections, automation.singers, suggestDuet, primaryShare, window, notify]);

  const lastPosition = useRef<{ track: Track | undefined; position: number; seek: number }>(undefined);
  useEffect(() => {
    if (draftPreview) lastPosition.current = undefined;
  }, [draftPreview]);
  useCreatorTick(isPlaying, !draftPreview, (raw) => {
    const duration = track?.duration_ms ?? 0;
    const position = raw + heard;
    const previous = lastPosition.current;
    const seek = seekRevision();
    const wrapped =
      here &&
      isPlaying &&
      duration > 5000 &&
      previous?.track === track &&
      previous.seek === seek &&
      previous.position > duration - 2500 &&
      position < 2000;
    lastPosition.current = { track, position, seek };
    if (!wrapped || !automate || !automation.pause) return;
    onPlayer({ command: "pause" });
    onPlayer({ command: "seek", positionMs: 0 });
  });

  const setLines = useCallback(
    (next: CreatorLine[] | ((previous: CreatorLine[]) => CreatorLine[]), timingCursor?: Cursor,
      { colors, structure }: { colors?: ReadonlyMap<string, string>; structure?: boolean } = {}) => {
      const previous = linesRef.current;
      const updated = typeof next === "function" ? next(previous) : next;
      if (lockText.current && !structure && !sameCreatorText(previous, updated)) return;
      let value = lockText.current ? updated : joinWords(updated);
      // Reattach colors when text editing, dragging or Genius replaces a heading.
      if (colors || previous.length !== value.length || value.some((line, i) =>
        line !== previous[i] && (line.singer !== previous[i].singer || line.voiceColors !== previous[i].voiceColors))) {
        value = applyVoicePalette(value, colors ?? voicePalette(previous));
      }
      // Repeated snaps and clearing an empty timing can produce fresh but identical lines.
      if (sameDraftLines(previous, value)) return;
      history.current.past = [...history.current.past.slice(-HISTORY_LIMIT), { lines: previous, timingCursor, structure, assist: current.current.assist }];
      history.current.future = [];
      replaceLines(value);
    },
    [replaceLines, joinWords],
  );
  // These actions add source text or combine existing units. They never
  // write the displayed romanization back into the source lyrics.
  const setStructure = useCallback((next: CreatorLine[]) => setLines(next, undefined, { structure: true }), [setLines]);
  const loadSourceLines = (next: CreatorLine[]) => {
    setLines(next, undefined, { colors: voicePalette(next) });
    setLineSync(detectLineSync(next));
  };
  const restoreHistory = useCallback((from: "past" | "future", to: "past" | "future") => {
    const entry = history.current[from].at(-1);
    if (!entry || (lockText.current && (entry.draft || (!entry.structure && !sameCreatorText(linesRef.current, entry.lines))))) return;
    history.current[from].pop();
    const { text, metadata, assist, appleOriginal } = current.current;
    const at = stateRef.current.cursor;
    history.current[to].push({
      lines: linesRef.current, assist,
      structure: entry.structure,
      timingCursor: entry.timingCursor && at,
      draft: entry.draft && { text, metadata, assist, appleOriginal },
    });
    setAssist(entry.draft ? entry.draft.assist : entry.assist);
    replaceLines(entry.lines, entry.draft ? "detect" : undefined);
    const restored = entry.timingCursor ?? clampCursor(entry.lines, at);
    if (entry.timingCursor) {
      scrolledAt.current = Date.now();
      timingScrollFromLine.current ??= at.line;
      manualTimingCursor.current = restored;
    }
    stateRef.current.cursor = restored;
    setCursor(restored);
    if (entry.draft) {
      setText(entry.draft.text);
      setMetadata(entry.draft.metadata);
      setAppleOriginal(entry.draft.appleOriginal);
    }
  }, [replaceLines]);
  const undo = useCallback(() => restoreHistory("past", "future"), [restoreHistory]);
  const redo = useCallback(() => restoreHistory("future", "past"), [restoreHistory]);

  const [geniusOpen, setGeniusOpen] = useState(false);
  const geniusMenu = useRef<HTMLSpanElement>(null);
  useCreatorMenuDismiss(geniusOpen, () => setGeniusOpen(false), geniusMenu);
  const [fetchingGenius, setFetchingGenius] = useState(false);
  const [geniusReview, setGeniusReview] = useState<{
    uri: string;
    before: CreatorLine[];
    applied: CreatorLine[];
    text: string;
    page?: DraftAssist["genius"];
    kind: GeniusKind;
  }>();
  const reviewingGenius = geniusReview?.uri === track?.uri ? geniusReview : undefined;
  const [ignoredGenius, setIgnoredGenius] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(readStorage(IGNORED_GENIUS) ?? "[]");
      return Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : [];
    } catch { return []; }
  });
  const reviewedChanges = useMemo(() => reviewingGenius &&
    geniusChanges(reviewingGenius.before, lines, reviewingGenius.text, reviewingGenius.kind),
  [lines, reviewingGenius]);
  const ignoreKey = (difference: GeniusChanges["differs"][number]) => JSON.stringify([track?.uri, difference.text, difference.genius]);
  const [linkEditor, setLinkEditor] = useState<GeniusLink & { uri: string; match: ReturnType<typeof geniusMatch> }>();
  const [linkBusy, setLinkBusy] = useState(false);
  const editLink = async () => {
    if (!track || linkBusy) return;
    setLinkBusy(true);
    try {
      const match = await matchFor(track);
      const details = await match.inspect();
      if (current.current.uri === track.uri) setLinkEditor({ ...details, uri: track.uri, match });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load the Genius match.", true);
    } finally { setLinkBusy(false); }
  };
  const changeLink = async (value?: string | null) => {
    if (!linkEditor || linkBusy || linkEditor.locked || current.current.uri !== linkEditor.uri) return;
    setLinkBusy(true);
    try {
      await linkEditor.match.update(linkEditor, value);
      geniusRequest.current = undefined;
      if (current.current.uri !== linkEditor.uri) return;
      setLinkEditor(undefined);
      setGeniusOpen(false);
      notify(value === undefined ? "Genius match cleared. The next lookup will search again."
        : value === null ? "Marked this recording as having no Genius page."
        : linkEditor.shared ? "Shared Genius match saved." : "Genius link saved locally.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save the Genius link.", true);
    } finally { setLinkBusy(false); }
  };
  const openGenius = async () => {
    if (!track || lockText.current) return;
    try {
      const url = await (await matchFor(track)).browserUrl();
      if (current.current.uri === track.uri) window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not load the Genius match.", true);
    }
  };
  const fromGenius = async (kind?: GeniusKind | "translation") => {
    if (!track || fetchingGenius || lockText.current) return;
    const uri = track.uri;
    const previousText = current.current.text;
    const fresh = !linesRef.current.length && !previousText.trim();
    setGeniusOpen(false);
    setFetchingGenius(true);
    try {
      if (kind === "translation") {
        const { original, english, reason, song } = await (await matchFor(track)).lookup("translation");
        if (current.current.uri !== uri || lockText.current) return;
        if (!original || !english) return notify(reason === "already_english" ? "Genius lists this song as English."
          : "Genius has no English translation for this song.", true);
        const before = current.current.lines;
        const next = fillGeniusTranslations(before, original, english);
        const count = next.filter((line, i) => line !== before[i]).length;
        if (count) { record(["genius_translation"], song); setLines(next); }
        notify(count ? `Filled ${count} missing English translations. Check the matches before saving.`
          : "No untranslated lines matched reliably.", !count);
        return;
      }
      const { found, page } = await fetchGenius(track);
      if (current.current.uri !== uri || lockText.current) return;
      if (kind) {
        const before = current.current.lines;
        if (!before.length) return;
        const changed = kind === "sections" ? applySections(before, found) :
          await alignGeniusLyrics(before, found).catch(() => applyGeniusLyrics(before, found));
        if (current.current.uri !== uri || lockText.current || current.current.lines !== before) return;
        if (kind === "sections" && !changed) {
          notify("Genius has no sections that match these lines.", true);
          return;
        }
        const applied = changed ? joinWords(kind === "sections" ? duetsFromSingers(changed, track.artists, suggestDuet, primaryShare) : changed) : before;
        if (changed) {
          record(kind === "sections" ? ["genius_sections", "genius_voices"] : ["genius_lyrics"], page);
          setLines(applied);
        }
        setGeniusReview({ uri, before, applied, text: found, kind, page });
      } else {
        if (current.current.text !== previousText || (fresh && linesRef.current.length)) {
          notify("Your lyrics changed while Genius was loading. Fetch again to replace the text.", true);
          return;
        }
        editedFor.current = uri;
        setAppleOriginal(undefined);
        const imported = linesFromGenius(found, track.artists, suggestDuet, primaryShare);
        record(["genius_lyrics", ...(imported.some(line => line.part) ? ["genius_sections" as const] : []),
          ...(imported.some(line => line.singer || line.sungBy) ? ["genius_voices" as const] : []),
          ...(imported.some(line => line.background) ? ["genius_background" as const] : [])], page);
        const drafted = fresh ? imported : keepTimings(linesRef.current, imported, "imported");
        const nextText = drafted.length ? toText(drafted) : geniusBackgrounds(found.replace(/[\uE000-\uE003]/g, ""));
        geniusTextDraft.current = drafted.length ? { uri, text: nextText, lines: drafted } : undefined;
        setText(nextText);
        setTextMode(true);
      }
    } catch (error) {
      if (current.current.uri !== uri || lockText.current) return;
      if (error instanceof GeniusLookupError) return notify(error.message, true);
      notify(kind === "translation" ? "Could not fetch the English translation. Check your Lyssna sign-in."
        : "Could not get lyrics from Genius. Open Genius and paste the lyrics or section names.", true);
    } finally {
      setFetchingGenius(false);
    }
  };
  const geniusButton = (
    <span ref={geniusMenu} className="ttml-export ttml-genius">
      <button disabled={!track || fetchingGenius || textLocked} onClick={() => { setLinkEditor(undefined); setGeniusOpen(!geniusOpen); }}
        title="Lyrics, lyric fixes, or sections from Genius" aria-label="Genius" aria-expanded={geniusOpen} aria-busy={fetchingGenius}>
        <Globe size={15} />
        <span className="ttml-label">{fetchingGenius ? "Asking Genius…" : "Genius"}</span>
      </button>
      {geniusOpen && linkEditor && linkEditor.uri === track?.uri ? (
        <div className="ttml-meta-menu ttml-genius-link" role="group" aria-label="Link Genius song">
          <label>Genius lyrics URL or song ID
            <input autoFocus disabled={linkBusy || linkEditor.locked} value={linkEditor.value} placeholder="https://genius.com/..."
              onChange={event => setLinkEditor({ ...linkEditor, value: event.target.value })}
              onKeyDown={event => {
                if (event.key === "Enter") { event.preventDefault(); void changeLink(linkEditor.value); }
              }} />
          </label>
          <small>{linkEditor.description}</small>
          {linkEditor.shared && <small>{linkEditor.locked ? "This shared match is locked."
            : "Shared changes apply to everyone with this recording."}</small>}
          {!linkEditor.locked && <>
            <button disabled={linkBusy || !linkEditor.value.trim()} onClick={() => void changeLink(linkEditor.value)}>
              {linkEditor.shared ? "Save shared match" : "Save link"}
            </button>
            {linkEditor.shared && <button disabled={linkBusy} onClick={() => void changeLink(null)}>Mark as no Genius page</button>}
            {linkEditor.saved && <button disabled={linkBusy} onClick={() => void changeLink()}>
              {linkEditor.localOnly ? "Clear local link" : linkEditor.shared ? "Clear shared match" : "Clear match"}
            </button>}
          </>}
          <button disabled={linkBusy} onClick={() => setLinkEditor(undefined)}>Back</button>
        </div>
      ) : geniusOpen && <div className="ttml-meta-menu" role="menu">
        <button role="menuitem" onClick={() => void fromGenius()}>Lyrics from Genius</button>
        <button role="menuitem" disabled={!lines.length} title="When signed in, sends draft lines to Lyssna for alignment"
          onClick={() => void fromGenius("lyrics")}>Fix lyrics from Genius</button>
        <button role="menuitem" disabled={!lines.length} onClick={() => void fromGenius("sections")}>Sections from Genius</button>
        <button role="menuitem" disabled={!lines.length || !hasLyssnaSession()} title="Requires Lyssna sign-in. Keeps existing translations."
          onClick={() => void fromGenius("translation")}>Fill missing English translations</button>
        <button role="menuitem" disabled={!track || textMode || !lines.some(line => line.singer || line.sungBy)}
          title="Update singer names and Duet sides using the current sections and Spotify credits"
          onClick={() => {
            setGeniusOpen(false);
            if (track) setLines(duetsFromSingers(lines, track.artists, true, primaryShare));
          }}>Apply suggested Duet</button>
        <button role="menuitem" disabled={linkBusy} onClick={() => void editLink()}>Link Genius song...</button>
        <button role="menuitem" onClick={() => { setGeniusOpen(false); void openGenius(); }}>Open Genius in browser</button>
      </div>}
    </span>
  );
  const [previewOn, setPreviewOn] = useState(showsPreview);
  const previewToggle = (
    <button
      aria-pressed={previewOn}
      className={previewOn ? "active" : ""}
      title="Show this draft on the Lyrics page, even before anything is saved"
      onClick={() => {
        if (!previewOn && track) publishDraftPreview(track.uri, true);
        setShowsPreview(!previewOn);
        setPreviewOn(!previewOn);
      }}
    >
      {previewOn ? <Eye size={15} /> : <EyeOff size={15} />}
      Show preview
    </button>
  );
  const [classic, setClassic] = useState(
    () => readStorage(CLASSIC_KEY) === "1",
  );
  const [tab, setTab] = useState<Tab>("write");
  const showSync = !classic || tab === "sync";
  const showEdit = !classic || tab === "write";
  // The separate Lyrics tab edits words as chips, with no timing in sight.
  const writing = classic && tab === "write";
  const writingRef = useRef(writing);
  writingRef.current = writing;
  const [wordRoman, setWordRoman] = useState(
    () => readStorage(WORD_ROMAN_KEY) === "1",
  );
  const songMetadata = useMemo(() => track ? {
    ...creatorTrackMeta(track), ...(!reviewing && catalogueMetadata?.uri === track.uri ? catalogueMetadata.fields : {}),
  } : undefined, [track, catalogueMetadata, reviewing]);
  const entries = useMemo(
    () =>
      songMetadata
        ? metadata
          ? withTrackMetadata(metadata, songMetadata)
          : defaultMetadata(songMetadata, loadAuthor())
        : (metadata ?? []),
    [metadata, songMetadata],
  );
  const sourceWriters = reviewing ? activeReview?.lyrics?.songwriters
    : state.lyrics_uri === track?.uri ? state.lyrics?.songwriters : undefined;
  const previewWriters = useMemo(() => songwriterNames(entries) ??
    (sourceWriters?.length ? sourceWriters : undefined), [entries, sourceWriters]);
  const previewing = classic && tab === "preview";
  const preview = useMemo(
    () => (previewing ? toLyrics(colored, previewWriters) : null),
    [previewing, colored, previewWriters],
  );
  // Word starts picked with Ctrl or Shift, dragged as one bunch.
  const [group, setGroup] = useState<Cursor[]>([]);
  const groupRef = useRef(group);
  groupRef.current = group;
  const shiftClickSelection = useRef<{ at: Cursor; lines: CreatorLine[]; group: Cursor[] }>(undefined);
  // Picked Space blocks, each named by the word after it.
  const [spaces, setSpaces] = useState<Cursor[]>([]);
  const spacesRef = useRef(spaces);
  spacesRef.current = spaces;
  useEffect(() => {
    shiftClickSelection.current = undefined;
    setGroup(previous => previous.length ? [] : previous);
    setSpaces(previous => previous.length ? [] : previous);
  }, [lines]);
  // Picks are single syllables, so one syllable of a word can be picked
  // without the rest.
  const inGroup = useCallback((at: Cursor) =>
    group.some((each) => each.line === at.line && each.unit === at.unit), [group]);
  const selectedWordGaps = (at: Cursor) => {
    if (group.length < 2 || !inGroup(at)) return [];
    const selected = new Set(group.map(({ line, unit }) => `${line}:${unit}`));
    return group.filter(({ line, unit }) => unit > 0 && lines[line]?.units[unit]?.joined === false &&
      selected.has(`${line}:${unit - 1}`));
  };
  const isSpace = (at: Cursor) =>
    spaces.some((each) => each.line === at.line && each.unit === at.unit);
  const pickSpace = (event: ReactMouseEvent, at: Cursor) => {
    if (picked.size) return;
    if (event.shiftKey || event.ctrlKey || event.metaKey)
      return setSpaces(
        isSpace(at)
          ? spaces.filter(
              (each) => each.line !== at.line || each.unit !== at.unit,
            )
          : [...spaces, at],
      );
    setSpaces([at]);
    setGroup([]);
  };
  const pickWord = useCallback((at: Cursor, range: boolean) => {
    const start = at;
    const base = group.length ? group : [cursor];
    if (range) {
      const from = cursor;
      const [first, last] =
        from.line < start.line ||
        (from.line === start.line && from.unit <= start.unit)
          ? [from, start]
          : [start, from];
      const picked: Cursor[] = [];
      for (let line = first.line; line <= last.line; line++)
        lines[line]?.units.forEach((unit, index) => {
          if (line === first.line && index < first.unit) return;
          if (line === last.line && index > last.unit) return;
          picked.push({ line, unit: index });
        });
      setGroup(picked);
      setSpaces(
        picked
          .slice(1)
          .filter(
            (at) => at.unit > 0 && !lines[at.line]?.units[at.unit]?.joined,
          ),
      );
      return;
    }
    const has = base.some(
      (each) => each.line === start.line && each.unit === start.unit,
    );
    setGroup(
      has
        ? base.filter(
            (each) => each.line !== start.line || each.unit !== start.unit,
          )
        : [...base, start],
    );
    setCursor(at);
  }, [cursor, group, lines]);
  const pickModifiedWord = useCallback((event: ReactMouseEvent, at: Cursor) => {
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) return false;
    if (event.shiftKey && event.detail === 2) return true;
    // The first click can change the range before the double-click arrives.
    shiftClickSelection.current = event.shiftKey && inGroup(at) && group.length > 1
      ? { at, lines, group }
      : undefined;
    pickWord(at, event.shiftKey);
    return true;
  }, [group, inGroup, lines, pickWord]);
  const moveDragged = (
    dragged: { at: Cursor; group?: Cursor[] },
    to: Cursor,
  ) =>
    dragged.group
      ? moveWords(lines, dragged.group, to)
      : moveWord(lines, dragged.at, to);
  // A new blank line's Type word here box takes focus once it renders.
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const addBlankLine = useCallback((after: number) => {
    setStructure(insertBlankLine(linesRef.current, after));
    setCursor({ line: after + 1, unit: 0 });
    setFocusLine(after + 1);
  }, [setStructure]);
  useEffect(() => {
    if (focusLine === null) return;
    list.current
      ?.querySelector<HTMLInputElement>(
        `[data-line="${focusLine}"] .ttml-chip-add`,
      )
      ?.focus();
    setFocusLine(null);
  }, [focusLine, lines]);
  // Word and line drags cancel the press, which would leave the box focused.
  useEffect(() => {
    if (draftPreview) return;
    const away = (event: PointerEvent) => {
      const box = focused();
      if (
        box instanceof window.HTMLInputElement &&
        box.classList.contains("ttml-chip-add") &&
        !box.contains(event.composedPath()[0] as Node)
      )
        box.blur();
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [draftPreview]);
  const applyText = () => {
    const geniusDraft = geniusTextDraft.current;
    const imported = geniusDraft?.uri === track?.uri ? geniusDraft : undefined;
    const previous = imported?.lines ?? lines;
    const unchanged = text === (imported?.text ?? toText(previous));
    const parsed = prepareNewDraft(unchanged ? previous : parseText(text, { bareSections: true, previous }));
    geniusTextDraft.current = undefined;
    const unknown = [...new Set(unknownSections(text))];
    if (unknown.length) notify(`Unrecognized section names left out: ${unknown.slice(0, 3).join(", ")}`, true);
    if (!parsed.length) setAssist(undefined);
    setLines(parsed);
    if (track && !imported && !lines.length && !initialDraft.current?.stored && parsed.length &&
        (parsed.some(line => line.part) || !parsed.some(line => line.opposite))) {
      sectionSeed.current = { uri: track.uri, lines: linesRef.current, text, automatic: false };
    }
    // Timing picks up at the first word still waiting for a tap.
    const line = parsed.findIndex((each) =>
      each.units.some((unit) => unit.start === undefined),
    );
    setCursor((at) =>
      line < 0
        ? clampCursor(parsed, at)
        : {
            line,
            unit: parsed[line].units.findIndex(
              (unit) => unit.start === undefined,
            ),
          },
    );
    setTextMode(false);
  };
  const openText = () => {
    if (lockText.current) return;
    geniusTextDraft.current = undefined;
    setText(toText(lines));
    setTextMode(true);
  };
  const [inline, setInline] = useState<(Cursor & { caretAtEnd?: boolean }) | null>(null);
  const focusInlineWord = (event: ReactFocusEvent<HTMLInputElement>) => {
    const field = event.currentTarget;
    if (inline?.caretAtEnd) {
      const end = field.value.length;
      field.setSelectionRange(end, end);
    } else {
      field.select();
    }
  };
  const commitWord = (at: Cursor, value: string) => {
    const next = editUnit(lines, at, value);
    if (next === lines) return;
    setLines(next);
    setCursor((cursor) => clampCursor(next, cursor));
  };

  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    at: Cursor;
    kind?: "line" | "section";
  } | null>(null);
  const [splitting, setSplitting] = useState<(Cursor & { adjust?: boolean }) | null>(null);
  const [splittingReading, setSplittingReading] = useState<Cursor | null>(null);
  const [sectionEdit, setSectionEdit] = useState<{
    line: number; part: string; singers: SingerBox[]; colors: Map<string, string>;
  }>();
  const sectionName = useId();
  const editSection = (line: number) => {
    if (!lockText.current) setSectionEdit({
      line,
      part: normalizeSongPart(lines[line]?.part ?? ""),
      colors: voicePalette(lines),
      singers: voicesOf(lines[sectionStart(lines, line)]?.singer ?? "")
        .map((name, id) => ({ id, name, original: name })),
    });
  };
  const [replacing, setReplacing] = useState<Cursor | null>(null);
  const openMenu = (event: ReactMouseEvent, at: Cursor) => {
    event.preventDefault();
    setCursor(at);
    setMenu({ x: event.clientX, y: event.clientY, at });
  };
  const openLineMenu = (event: ReactMouseEvent, line: number) => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    setCursor(clampCursor(lines, { line, unit: 0 }));
    setMenu({
      x: event.clientX,
      y: event.clientY,
      at: { line, unit: 0 },
      kind: "line",
    });
  };
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  const clearPicks = useCallback((keepLines = false) => {
    if (!keepLines) setPicked(previous => previous.size ? new Set() : previous);
    setGroup(previous => previous.length ? [] : previous);
    setSpaces(previous => previous.length ? [] : previous);
    shiftClickSelection.current = undefined;
  }, []);
  const clickWord = useCallback((event: ReactMouseEvent, at: Cursor) => {
    if (pickModifiedWord(event, at)) {
      if (pickedRef.current.size) setPicked(new Set());
      return true;
    }
    clearPicks();
    return false;
  }, [clearPicks, pickModifiedWord]);
  const copiedLines = useRef<{ text: string; lines: CreatorLine[] }>(undefined);
  const pastedSelection = useRef<Set<number> | undefined>(undefined);
  const insertCopiedLines = useCallback((after: number, copies: CreatorLine[], unit = 0, keepSections = true) => {
    const next = insertLineCopies(linesRef.current, after, copies, keepSections);
    setStructure(next);
    if (next.length !== linesRef.current.length) return;
    pastedSelection.current = new Set(copies.map((_, i) => after + 1 + i));
    pickedFrom.current = after + copies.length;
    setCursor(clampCursor(next, { line: after + 1, unit }));
    setGroup([]);
    setSpaces([]);
  }, [setStructure]);
  const pickedFrom = useRef(0);
  const selectAllLines = useCallback(() => {
    setGroup([]);
    setSpaces([]);
    setPicked(new Set(linesRef.current.map((_, index) => index)));
  }, []);
  useEffect(() => {
    setPicked(pastedSelection.current ?? new Set());
    pastedSelection.current = undefined;
  }, [lines.length, track?.uri]);
  const pick = (index: number, range: boolean) => {
    setGroup([]);
    setSpaces([]);
    const anchor = picked.size ? pickedFrom.current : cursor.line;
    const [from, to] = [anchor, index].sort((a, b) => a - b);
    pickedFrom.current = index;
    setPicked((old) => {
      const next = new Set(old);
      if (range) for (let at = from; at <= to; at++) next.add(at);
      else if (!next.delete(index)) next.add(index);
      return next;
    });
  };
  const sectionLines = (index: number) =>
    new Set(Array.from({ length: sectionEnd(lines, index) - index }, (_, offset) => index + offset));
  const selectSection = (index: number) => {
    setGroup([]);
    setSpaces([]);
    pickedFrom.current = index;
    setPicked(sectionLines(index));
    root.querySelector<HTMLButtonElement>(`[data-section-start="${index}"]`)?.focus({ preventScroll: true });
  };
  const pickLine = (event: ReactMouseEvent<HTMLButtonElement>, index: number) => {
    event.stopPropagation();
    if (event.detail > 0) event.currentTarget.closest<HTMLElement>(".ttml-line")?.focus({ preventScroll: true });
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      pick(index, event.shiftKey);
      return;
    }
    if (cursor.line !== index) {
      clickedLine.current = index;
      setCursor(clampCursor(lines, { line: index, unit: 0 }));
    }
    setGroup([]);
    setSpaces([]);
    pickedFrom.current = index;
    setPicked(new Set([index]));
  };
  const flagLine = (index: number, key: "background" | "opposite") =>
    setLines(
      picked.has(index)
        ? setLineFlag(lines, picked, key, !lines[index][key])
        : toggleLine(lines, index, key),
    );
  const [shiftInput, setShiftInput] = useState("0");
  const shiftBy = Number(shiftInput);
  const allPicked = (key: "background" | "opposite") =>
    [...picked].every((index) => lines[index]?.[key]);
  const pickBar = picked.size > 0 && (
    <div className="ttml-pick-bar" role="toolbar" aria-label="Selected lines">
      <strong>
        {picked.size} line{picked.size === 1 ? "" : "s"} selected
      </strong>
      <button
        className={allPicked("background") ? "active" : ""}
        aria-pressed={allPicked("background")}
        onClick={() =>
          setLines(
            setLineFlag(lines, picked, "background", !allPicked("background")),
          )
        }
      >
        Background
      </button>
      <button
        className={allPicked("opposite") ? "active" : ""}
        aria-pressed={allPicked("opposite")}
        onClick={() =>
          setLines(
            setLineFlag(lines, picked, "opposite", !allPicked("opposite")),
          )
        }
      >
        Duet
      </button>
      <label className="ttml-offset">
        Shift
        <input
          type="number"
          step={10}
          value={shiftInput}
          aria-label="Shift selected lines by milliseconds"
          onKeyDown={event => {
            if (event.key === "Enter") leaveField(event);
          }}
          onChange={event => setShiftInput(event.currentTarget.value)}
        />
        ms
      </label>
      <button
        disabled={!shiftBy}
        onClick={() => setLines(shiftLines(lines, picked, shiftBy))}
      >
        Shift timing
      </button>
      <button onClick={() => setLines(clearLines(lines, picked))}>
        Clear timing
      </button>
      <button
        className="danger"
        disabled={textLocked}
        onClick={() => restructure(removeLines(lines, picked))}
      >
        <Trash2 size={14} />
        Delete
      </button>
      <span className="ttml-pick-end">
        <button onClick={selectAllLines}>
          Select all
        </button>
        <button onClick={() => setPicked(new Set())}>Deselect</button>
      </span>
    </div>
  );
  const restructure = (next: CreatorLine[]) => {
    if (next === lines) return;
    setLines(next);
    setCursor((cursor) => clampCursor(next, cursor));
  };
  const splitDraft = (japanese = false) => {
    const next = japanese ? splitJapanese(lines) : splitSyllables(lines);
    if (next === lines) {
      notify(japanese ? "No Japanese words to split per symbol." : "No words to split into syllables.");
      return;
    }
    record(["auto_split"]);
    restructure(next);
    notify(japanese ? "Split Japanese words per symbol." : "Split words into syllables.");
  };
  const [showFixSplits, setShowFixSplits] = useState(() => readStorage(SHOW_FIX_SPLITS_KEY) === "1");
  const fixDraftSplits = () => {
    const { lines: fixed, count } = fixSplits(lines, learned);
    if (!count) {
      notify("No splits to fix.");
      return;
    }
    record(["auto_split"]);
    setLines(fixed);
    notify(`Fixed splits in ${count} ${count === 1 ? "word" : "words"}.`);
  };
  const japanese = useMemo(() => hasJapanese(lines), [lines]);
  const splitButtons = <>
    {showShortcut("split") && <button onClick={() => splitDraft()} title="Split whole words using their timing, the syllable dictionary and your saved splits. Very fast words stay whole.">
      <Wand2 size={15} /> Split all syllables
    </button>}
    {showShortcut("japanese") && japanese && <button onClick={() => splitDraft(true)} title="Split Japanese by symbol while preserving small kana, long vowels, and word readings">
      <Languages size={15} /> Split Japanese per symbol
    </button>}
    {showFixSplits && <button type="button" disabled={!lines.length} onClick={fixDraftSplits}
      title="Correct existing splits using saved splits, the dictionary and speech suggestions. Whole words stay intact.">
      <Scissors size={15} /> {fixSplitsLabel}
    </button>}
  </>;
  const [romanNote, setRomanNote] = useState("");
  const [timeReadings, setTimeReadings] = useState(
    () => readStorage(SYNC_ROMAN_KEY) === "1",
  );
  const syncRoman = timeReadings && !textLocked && !lineSync;
  const [translatePrompt, setTranslatePrompt] = useState(false);
  useEffect(() => { setTranslatePrompt(false); }, [track?.uri]);
  const [translating, setTranslating] = useState(false);
  const autoTranslate = async () => {
    if (!track || translating || textMode || textLocked) return;
    const uri = track.uri;
    const before = lines;
    const normalize = (line: CreatorLine) => textOf(line).trim().replace(/\s+/gu, " ");
    const needs = (line: CreatorLine) => !line.translation?.trim() && /\p{L}/u.test(normalize(line));
    if (!before.some(needs)) return notify("No missing translations.");
    setTranslating(true);
    try {
      const match = hasLyssnaSession()
        ? await matchFor(track).then(page => page.lookup("translation")).catch(() => undefined)
        : undefined;
      if (current.current.uri !== uri || lockText.current) return;
      const aligned = match?.original && match.english ? fillGeniusTranslations(before, match.original, match.english) : before;
      const missing = [...new Set(aligned.filter(needs).map(normalize).filter(text => text.length <= 500))];
      const translations = missing.length ? await readTranslation(missing, "en") : new Map<string, string>();
      if (current.current.uri !== uri || lockText.current) return;
      let genius = 0;
      let count = 0;
      const next = linesRef.current.map((line, index) => {
        if (!needs(line) || !before[index] || normalize(line) !== normalize(before[index])) return line;
        const fromGenius = aligned[index] !== before[index] && aligned[index].translation;
        const translation = fromGenius || translations.get(normalize(line));
        if (!translation) return line;
        if (fromGenius) genius++;
        count++;
        return { ...line, translation };
      });
      if (count) setLines(next);
      if (genius) record(["genius_translation"], match?.song);
      notify(count ? `Filled ${count} missing translations. Check them before submitting.` : "No new English translations found.");
    } catch {
      if (current.current.uri === uri) notify("Could not translate these lines. Try again later.", true);
    } finally {
      setTranslating(false);
    }
  };
  const translateButton = showShortcut("translate") && <button disabled={translating || textLocked || textMode || !track}
    onClick={() => setTranslatePrompt(true)} title="Fill missing English translations using Genius and Google Translate">
    <Languages size={15} />{translating ? "Translating..." : "Auto translate"}
  </button>;
  const autoRomanize = async () => {
    const source = current.current.uri;
    const request = romanizeRequest(lines);
    setRomanNote("Romanizing…");
    const [result, genius] = await Promise.all([
      romanizeLyrics(request, state.settings.romaji_as_written).catch(() => null),
      track && request.lines.some(line => /[^\p{Script=Latin}\p{Number}\p{Punctuation}\s]/u.test(line.text))
        ? matchFor(track).then(match => match.lookup("romanized")).then(answer => answer.text ?? "").catch(() => "")
        : "",
    ]);
    if (source !== current.current.uri) {
      setRomanNote("");
      return;
    }
    if (!result) {
      setRomanNote("Couldn’t romanize these lyrics. Try again.");
      return;
    }
    const found = result.lines.some((line, lineIndex) =>
      line.words.some(
        (word, index) =>
          word.text.trim() !==
          request.lines[lineIndex]?.words[index]?.text.trim(),
      ),
    );
    setRomanNote(
      found
        ? ""
        : "Nothing to romanize: these lyrics are already in Latin letters.",
    );
    if (!found) return;
    const reading = genius ? readingsFrom(request, result, genius.replace(/[\uE000-\uE003]/g, "")).lyrics : result;
    const before = linesRef.current;
    setLines(applyRomanized(before, request, reading));
    if (before !== linesRef.current) record(["auto_romanize"]);
  };
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState("");
  const dragScroll = useRef({ speed: 0, frame: 0 });
  useEffect(() => {
    const scroll = dragScroll.current;
    return () => cancelAnimationFrame(scroll.frame);
  }, []);
  const endDrag = () => {
    setDrag(null);
    setDrop("");
    dragScroll.current.speed = 0;
  };
  const scrollWhileDragging = (event: ReactDragEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const edge = Math.min(90 * editorScale, box.height / 4);
    const reach = (distance: number) =>
      Math.min(1, 1 - distance / edge) ** 2 * 22;
    const scroll = dragScroll.current;
    scroll.speed =
      event.clientY - box.top < edge
        ? -reach(event.clientY - box.top)
        : box.bottom - event.clientY < edge
          ? reach(box.bottom - event.clientY)
          : 0;
    if (!scroll.speed || scroll.frame) return;
    const element = event.currentTarget;
    const step = () => {
      if (!scroll.speed) {
        scroll.frame = 0;
        return;
      }
      element.scrollTop += scroll.speed;
      scroll.frame = requestAnimationFrame(step);
    };
    scroll.frame = requestAnimationFrame(step);
  };
  const startDrag = (event: ReactDragEvent, next: Drag) => {
    event.stopPropagation();
    if (lockText.current) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", "");
    if (next.kind === "word") {
      // Shows every word being moved, not just the block under the pointer.
      const units = lines[next.at.line]?.units ?? [];
      const { start, end } = wordBounds(units, next.at.unit);
      const text = next.group
        ? [...next.group]
            .sort((a, b) => a.line - b.line || a.unit - b.unit)
            .map((at) => lines[at.line]?.units[at.unit]?.text ?? "")
            .join(" ")
        : units
            .slice(start, end)
            .map((unit) => unit.text)
            .join("");
      const ghost = document.createElement("div");
      ghost.className = "ttml-drag-ghost";
      ghost.textContent = text;
      root.append(ghost);
      event.dataTransfer.setDragImage(ghost, 12, 16);
      setTimeout(() => ghost.remove());
    }
    setDrag(next);
  };
  const dragLines = (event: ReactDragEvent, line: number) => {
    const selected = picked.has(line) ? picked : new Set([line]);
    const sections = new Set<number>();
    if (selected.size > 1) for (const index of selected) {
      if (lines[index]?.part && [...sectionLines(index)].every(member => selected.has(member))) sections.add(index);
    }
    startDrag(event, { kind: "line", line, selected, sections });
  };
  const dragSection = (event: ReactDragEvent, line: number) =>
    startDrag(event, event.shiftKey
      ? { kind: "line", line, selected: sectionLines(line), sections: new Set([line]) }
      : { kind: "heading", line });
  // The picked words, or the selected word when none are picked.
  const pickedWords = () => (group.length ? group : [cursor]);
  const dragWords = (event: ReactDragEvent, at: Cursor) => {
    const words = pickedWords();
    const carry = words.some(
      (each) => each.line === at.line && each.unit === at.unit,
    );
    startDrag(
      event,
      carry && words.length > 1
        ? { kind: "word", at, group: words }
        : { kind: "word", at },
    );
  };
  const over = (event: ReactDragEvent, key: string) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    setDrop(key);
  };
  const finishDrop = (event: ReactDragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    endDrag();
  };
  const land = (event: ReactDragEvent, next: CreatorLine[]) => {
    finishDrop(event);
    restructure(next);
  };
  const canJoinSection = (moving: LineDrag, index: number) =>
    !!lines[index]?.part && moving.sections.size === 0;
  const landLines = (event: ReactDragEvent, moving: LineDrag, before: number, joinSection = false) => {
    finishDrop(event);
    const result = moveLines(lines, moving.selected, before, joinSection, moving.sections);
    if (!result) return;
    setLines(result.lines);
    setPicked(new Set(Array.from({ length: result.count }, (_, index) => result.start + index)));
    pickedFrom.current = result.order.indexOf(moving.line);
    setCursor((at) => clampCursor(result.lines, { ...at, line: result.order.indexOf(at.line) }));
  };
  const landHeading = (event: ReactDragEvent, from: number, before: number) => {
    finishDrop(event);
    const result = moveSectionHeading(lines, from, before);
    if (!result) return;
    setLines(result.lines);
    const movedIndex = (index: number) => result.positions[index] >= 0 ? result.positions[index] : result.headingIndex;
    setCursor(at => clampCursor(result.lines, { ...at, line: movedIndex(at.line) }));
    setPicked(previous => new Set([...previous].map(movedIndex)));
    pickedFrom.current = movedIndex(pickedFrom.current);
    setGroup([]);
    setSpaces([]);
  };
  const overHeadingRow = (event: ReactDragEvent, index: number) => {
    const before = firstHalf(event, true);
    over(event, `${before && lines[index].part ? "section" : "line"}:${index}:${before ? "before" : "after"}`);
  };
  const dropClass = (key: string) =>
    drop.startsWith(`${key}:`) ? ` drop-${drop.slice(key.length + 1)}` : "";
  const voiceGroup = (index: number, word?: { at: Cursor; targets: Cursor[] }): MenuAction[][] => {
    const voices = sectionVoices(lines, index);
    if (!voices.length) return [];
    const currentVoice = lineVoice(lines, index);
    const targets = picked.has(index) ? picked : [index];
    const actions: MenuAction[] = [];
    if (word) {
      const own = unitVoice(lines, word.at);
      actions.push({
        icon: Users, label: word.targets.length > 1 ? "Words sung by" : "Word sung by",
        submenu: voices.map((voice, at) => ({
          label: voice, checked: at === (own >= 0 ? own : currentVoice),
          run: () => setLines(setUnitVoice(lines, word.targets, voice)),
        })),
      });
    }
    actions.push({
      icon: Users, label: picked.has(index) && picked.size > 1 ? "Lines sung by" : "Line sung by",
      submenu: voices.map((voice, at) => ({
        label: voice, checked: at === currentVoice,
        run: () => setLines(setLineVoice(lines, targets, voice)),
      })),
    });
    return [actions];
  };
  const commentActions = (index: number, unit?: number): MenuAction[][] => {
    const line = lines[index];
    const text = line && textOf(line);
    if (!commentOnQuote || !text?.trim()) return [];
    const matches = matchingReviewLines(lines, line, textOf);
    const actions: MenuAction[] = [{
      icon: MessageSquare, label: "Comment on line...",
      run: () => commentOnQuote({ text, startsMs: matches.map(match => lineSpan(match)?.start) }),
    }];
    if (unit !== undefined && line.units[unit]) {
      const wordsOf = (line: CreatorLine): ReviewQuoteWord[] => {
        const words: ReviewQuoteWord[] = [];
        const lineStart = lineSpan(line)?.start;
        for (let at = 0; at < line.units.length;) {
          const { end } = wordBounds(line.units, at);
          const parts = line.units.slice(at, end);
          words.push({
            text: parts.map(part => part.text).join(""),
            startMs: parts.find(part => part.start !== undefined)?.start ?? lineStart,
          });
          at = end;
        }
        return words;
      };
      const wordIndex = line.units.slice(1, unit + 1).filter(part => !part.joined).length;
      const quote = matchingWordQuote(matches, wordsOf(line), wordIndex, wordsOf);
      if (quote) actions.push({ icon: MessageSquare, label: "Comment on word...", run: () => commentOnQuote(quote) });
    }
    return [actions];
  };
  const moveToPlayhead = (index: number): MenuAction[] => {
    if (!picked.has(index)) return [];
    const start = Math.min(...Array.from(picked, i => lines[i] ? lineSpan(lines[i])?.start ?? Infinity : Infinity));
    return [{
      icon: Play, label: "Move timing to playhead",
      disabled: !here || !Number.isFinite(start),
      run: () => setLines(shiftLines(lines, picked, Math.max(0, Math.round(read())) - start)),
    }];
  };
  const insertActions = (index: number): MenuAction[] => [
    { icon: BetweenHorizontalStart, label: "Insert line above", run: () => addBlankLine(index - 1) },
    { icon: BetweenHorizontalEnd, label: "Insert line below", run: () => addBlankLine(index) },
    { icon: Copy, label: "Duplicate line", run: () => setStructure(duplicateLine(lines, index)) },
  ];
  const lineMenuGroups = (index: number): MenuAction[][] => {
    const line = lines[index];
    if (!line) return [];
    const span = lineSpan(line);
    const timing: MenuAction[] = [
      ...moveToPlayhead(index),
      { icon: Play, label: "Play from this line", disabled: !span, run: () => span && seek(span.start) },
      { icon: TimerOff, label: "Clear line timing", disabled: !span, run: () => setLines(clearLines(lines, new Set([index]))) },
    ];
    const directions: MenuAction[] = ([
      [undefined, "Auto direction"],
      ["ltr", "Left to right"],
      ["rtl", "Right to left"],
    ] as const).map(([direction, label]) => ({
      icon: direction === "rtl" ? ArrowLeft : direction === "ltr" ? ArrowRight : ArrowLeftRight,
      label,
      checked: line.direction === direction,
      run: () => {
        if (line.direction === direction) return;
        setLines(lines.map((item, i) => i === index ? { ...item, direction } : item));
      },
    }));
    if (textLocked) return [insertActions(index), timing, directions, ...commentActions(index)];
    return [
      insertActions(index),
      [
        {
          icon: Layers, label: "Background vocal",
          checked: line.background,
          run: () => flagLine(index, "background"),
        },
        ...(!sectionVoices(lines, index).length ? [{
          icon: Users, label: "Duet",
          checked: line.opposite,
          run: () => flagLine(index, "opposite"),
        }] : []),
      ],
      ...voiceGroup(index),
      directions,
      ...((picked.has(index) ? [...picked] : [index]).some(i => lines[i]?.translation) ? [[{
        icon: Eraser, label: picked.has(index) && picked.size > 1 ? "Clear selected translations" : "Clear translation",
        run: () => setLines(lines.map((item, i) => (picked.has(index) ? picked.has(i) : index === i)
          ? { ...item, translation: undefined } : item)),
      }]] : []),
      [{
        icon: BookmarkPlus, label: line.part ? "Edit section" : "Start section here",
        run: () => editSection(index),
      }, ...(line.part ? [{ icon: Eraser, label: "Remove section", run: () => setLines(setSection(lines, index)) }] : [])],
      timing,
      [
        {
          icon: Trash2, label: "Delete line",
          run: () => restructure(removeLine(lines, index)),
        },
      ],
      ...commentActions(index),
    ];
  };
  const menuGroups = (at: Cursor): MenuAction[][] => {
    const line = lines[at.line];
    const unit = line?.units[at.unit];
    if (!line || !unit) return [];
    const gaps = selectedWordGaps(at);
    const joins: MenuAction[] = [];
    if (gaps.length) joins.push({
      icon: Link2, label: "Remove spaces",
      run: () => setStructure(removeSpaces(lines, gaps)),
    });
    if (at.unit > 0) joins.push({
      icon: unit.joined ? Space : Link2,
      label: unit.joined ? "Space before this syllable" : "Join to the word before",
      run: () => setStructure(toggleJoin(lines, at)),
    });
    const following = line.units[at.unit + 1];
    if (following) joins.push({
      icon: Merge, label: following.joined ? "Merge with next syllable" : "Merge with next word",
      run: () => {
        setStructure(mergeNext(lines, at));
        setCursor(at);
      },
    });
    if (textLocked) return [[
      ...moveToPlayhead(at.line),
      { icon: Play, label: "Play from this word", disabled: unit.start === undefined, run: () => playUnit(at) },
      { icon: TimerOff, label: "Clear word timing", run: () => setLines(clearTiming(lines, at)) },
    ], ...(joins.length ? [joins] : []), insertActions(at.line), ...commentActions(at.line, at.unit)];
    const suggestion = suggestSplit(unit.text, learned, unit);
    const chosen =
      group.length > 1 &&
      group.some((each) => each.line === at.line && each.unit === at.unit);
    const firstChosen = Math.min(
      ...group.filter((each) => each.line === at.line).map((each) => each.unit),
    );
    return [
      [
        ...moveToPlayhead(at.line),
        ...(unit.joined || line.units[at.unit + 1]?.joined ? [{
          icon: Scissors, label: "Adjust split", run: () => setSplitting({ ...at, adjust: true }),
        }] : []),
        { icon: Scissors, label: "Split word…", run: () => syncRoman && unit.roman ? setSplittingReading(at) : setSplitting(at) },
        ...(!syncRoman && unit.roman ? [{ icon: Scissors, label: "Split reading…", run: () => setSplittingReading(at) }] : []),
        {
          icon: Wand2, label: "Auto-segment word",
          disabled: !suggestion.length,
          run: () => {
            record(["auto_split"]);
            restructure(splitUnit(lines, at, cutAt(unit.text, suggestion)));
          },
        },
        {
          icon: Replace, label: "Replace word…",
          run: () => setReplacing(at),
        },
        ...joins,
        { icon: Trash2, label: "Delete word", run: () => commitWord(at, "") },
      ],
      [
        {
          icon: CornerDownLeft, label: "Move following words to new line",
          disabled: (chosen ? firstChosen : at.unit) === 0,
          run: () => restructure(breakLine(lines, at, false, group)),
        },
        {
          icon: CornerDownLeft, label: chosen
            ? "Move selected words to new line"
            : "Move this word to new line",
          disabled: !chosen && line.units.length < 2,
          run: () => restructure(breakLine(lines, at, true, group)),
        },
      ],
      [
        {
          icon: Layers, label: "Background line",
          checked: line.background,
          run: () => setLines(toggleLine(lines, at.line, "background")),
        },
        ...(!sectionVoices(lines, at.line).length ? [{
          icon: Users, label: "Duet line",
          checked: line.opposite,
          run: () => setLines(toggleLine(lines, at.line, "opposite")),
        }] : []),
      ],
      ...voiceGroup(at.line, { at, targets: chosen ? group : [at] }),
      [
        ...insertActions(at.line),
        {
          icon: Trash2, label: "Delete line",
          run: () => restructure(removeLine(lines, at.line)),
        },
      ],
      ...commentActions(at.line, at.unit),
    ];
  };
  const confirmReplace = (at: Cursor, choice: ReplaceChoice) => {
    const unit = lines[at.line]?.units[at.unit];
    setReplacing(null);
    if (!unit) return;
    if (!choice.replaceAll) return commitWord(at, choice.value);
    restructure(
      replaceMatching(lines, unit.text, choice.value, choice.matchCase),
    );
  };
  const confirmSplit = (at: Cursor & { adjust?: boolean }, choice: SplitChoice) => {
    const unit = lines[at.line]?.units[at.unit];
    setSplitting(null);
    if (!unit) return;
    if (choice.learned) {
      const next = { ...learned, [choice.learned.key]: choice.learned.offsets };
      setLearned(next);
      writeStorage(SPLITS_KEY, JSON.stringify(next));
    }
    if (choice.automatic) record(["auto_split"]);
    if (at.adjust) {
      restructure(adjustSplit(lines, at, choice.offsets));
      setCursor({ line: at.line, unit: wordBounds(lines[at.line].units, at.unit).start });
      clearPicks();
      return;
    }
    restructure(
      choice.applyAll
        ? splitMatching(
            lines,
            unit.text,
            (match) => cutAt(match.text, choice.automatic
              ? fitSplitToTiming(match.text, choice.automatic, match)
              : choice.offsets),
            choice.ignoreCase,
          )
        : splitUnit(lines, at, cutAt(unit.text, choice.offsets)),
    );
  };
  const seedable = !reviewing && here && state.lyrics_uri === track?.uri && !!sourceLyrics?.lines.length;
  const manualSource = !automate && !reviewing && here && !resettingSource;
  const seedHint = reviewing ? "Review uses the submitted lyrics" : resettingSource ? "Looking up lyrics..." : manualSource ? "Load lyrics without running automated tasks" : seedable
    ? sourceLyrics.estimated_words ? "Estimated word timings you can edit" : `Use the lyrics from ${sourceLyrics.source}`
    : !here ? "Play this song to look up its lyrics"
      : state.lyrics_pending ? "Looking up lyrics…" : "No lyrics found from Creator sources";
  const startFromLyrics = () => {
    if (manualSource) return void resetToSource(true);
    if (!track || !seedable || lockText.current) return;
    setAssist(undefined);
    const seeded = prepareNewDraft(fromLyrics(sourceLyrics));
    setDraftReview(undefined);
    setAppleOriginal(sourceLyrics.appleOriginal);
    loadSourceLines(seeded);
    const normalized = linesRef.current;
    const seededText = toText(normalized);
    sectionSeed.current = { uri: track.uri, lines: normalized, text: seededText, automatic: false };
    setText(seededText);
    setCursor({ line: 0, unit: 0 });
  };
  const [checkedSource, setCheckedSource] = useState<{ uri: string; basedOn?: Lyrics; lines: CreatorLine[]; name: string }>();
  const availableSource = state.lyrics_uri === track?.uri && sourceLyrics?.lines.length &&
    sourceLyrics.source !== "Imported TTML" && sourceLyrics.source !== "Imported LRC" ? sourceLyrics : undefined;
  const sourceLines = useMemo(() => state.lyrics_uri === track?.uri && sourceLyrics?.lines.length
    ? automationPaused ? fromLyrics(sourceLyrics, { preserveSpans: true }) : joinWords(fromLyrics(sourceLyrics))
    : undefined, [state.lyrics_uri, sourceLyrics, track?.uri, joinWords, automation.hyphens, automationPaused]);
  const previewSourceLines = activeReview?.lines ?? sourceLines;
  useLayoutEffect(() => {
    const initial = initialDraft.current;
    if (!track || initial?.uri !== track.uri || lines !== linesRef.current) return;
    const edited = lyricsDifferForPreview(initial.lines, lines);
    const matchesSource = !!previewSourceLines && !lyricsDifferForPreview(previewSourceLines, lines);
    showLive(track.uri, {
      songwriters: previewWriters,
      lines,
      displayLines: colored,
      matchesSource,
      edited,
      songDraft: draftReview || reviewing ? undefined : { song: track, lines, assist },
      submittedLyrics: activeReview?.lyrics,
      previewOnClose: (edited || (initial.stored && (!!activeReview || !state.lyrics_pending))) &&
        !matchesSource,
    });
  }, [lines, assist, colored, track, previewWriters, previewSourceLines, state.lyrics_pending, draftReview, reviewing, activeReview]);
  const checked = checkedSource?.uri === track?.uri && checkedSource?.basedOn === sourceLyrics ? checkedSource : undefined;
  const comparedSourceLines = activeReview?.lines ?? checked?.lines ?? (availableSource ? sourceLines : undefined);
  const sourceName = activeReview ? "Submitted Lyrics" : checked?.name ?? availableSource?.source;
  const matchesSource = useMemo(() => comparedSourceLines && sameDraftLines(comparedSourceLines, lines) &&
    (!activeReview || JSON.stringify(metadata) === JSON.stringify(activeReview.entries)),
    [comparedSourceLines, lines, activeReview, metadata]);
  const currentSource = sourceName && matchesSource ? `Current source: ${sourceName}` : undefined;
  const resetLabel = resettingSource ? "Finding source…" : currentSource ?? (activeReview ? "Reset to Submitted Lyrics" : "Reset to source");
  const [clearArmed, setClearArmed] = useState(false);
  useEffect(() => {
    if (!clearArmed) return;
    const timer = window.setTimeout(() => setClearArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [clearArmed, window]);
  useEffect(() => { setClearArmed(false); setSectionEdit(undefined); setSplittingReading(null); }, [track?.uri]);
  const clearDraft = () => {
    if (!track || !here || lockText.current) return;
    if (!clearArmed) {
      setClearArmed(true);
      return;
    }
    history.current.past = [...history.current.past.slice(-HISTORY_LIMIT), {
      lines, draft: { text, metadata, assist, appleOriginal },
    }];
    history.current.future = [];
    editedFor.current = track.uri;
    replaceLines([], "detect");
    setText("");
    setMetadata(undefined);
    setAssist(undefined);
    setAppleOriginal(undefined);
    setCursor({ line: 0, unit: 0 });
    setClearArmed(false);
    notify("Draft cleared. Earlier saves are still under Saves.");
  };
  const draftActions = <>
    {instrumentalAction}
    {showShortcut("brackets") && !textMode && <button type="button" disabled={!lines.length} onClick={() => {
      const next = bracketsToBackground(lines);
      if (next === lines) { notify("No words in brackets to move."); return; }
      restructure(next);
      notify("Moved bracketed lyrics to background vocals.");
    }}>Brackets to background</button>}
    {showShortcut("clearDraft") && <button type="button" className={clearArmed ? "danger" : undefined} onClick={clearDraft}
      disabled={!here || (!lines.length && !text.trim() && !metadata)}>
      <Trash2 size={15} aria-hidden="true" />{clearArmed ? "Click again to clear" : "Clear draft"}
    </button>}
  </>;
  const autoFetch = () => {
    if (!track || !here || reviewing || textMode || lockText.current || resettingSource || submitting) return;
    onAutoFetch();
    setDraftAutomation({ uri: track.uri, paused: false });
    // Only seed empty drafts. Existing edits and timings are the starting point.
    const seed = !lines.length && !text.trim() && automation.lyrics && seedable ? sourceLyrics : undefined;
    const input = seed ? fromLyrics(seed) : lines;
    if (!input.length) {
      if (!automate && automation.lyrics && !text.trim()) return;
      notify("No draft lyrics available for Auto fetch.");
      return;
    }
    const joined = automation.hyphens ? joinHyphenated(input) : input;
    const prepared = autoSplit ? splitSyllables(joined) : joined;
    if (prepared !== joined) record(["auto_split"]);
    if (seed) {
      setAppleOriginal(seed.appleOriginal);
      loadSourceLines(prepared);
      setCursor(cursorAt(prepared, read()));
    } else restructure(prepared);
    const next = linesRef.current;
    const nextText = seed || (next !== lines && text === toText(lines)) ? toText(next) : text;
    if (nextText !== text) setText(nextText);
    sectionSeed.current = { uri: track.uri, lines: next, text: nextText, automatic: false };
    notify("Running enabled automations on this draft.");
  };
  const resetToSource = async (manualStart = false) => {
    if (!track || !here || resettingSource || lockText.current) return;
    const draft = current.current;
    // Invalidate an in-flight Genius response immediately, even before React commits.
    if (sectionSeed.current) sectionSeed.current = { ...sectionSeed.current };
    setResettingSource(true);
    try {
      const lyrics = activeReview?.lyrics ?? await onResetToSource(track);
      const latest = current.current;
      if (!root.isConnected || latest.uri !== draft.uri || latest.review !== draft.review || lockText.current) return;
      if (linesRef.current !== draft.lines || latest.text !== draft.text ||
        latest.metadata !== draft.metadata || latest.appleOriginal !== draft.appleOriginal) {
        notify("The draft changed while looking up source lyrics.", true);
        return;
      }
      if (!lyrics?.lines.length || (!activeReview && !canSeed(lyrics))) {
        notify("No source lyrics found for this song.", true);
        return;
      }
      const name = activeReview ? "Submitted Lyrics" : lyrics.source;
      const seeded = activeReview?.lines ?? fromLyrics(lyrics, { preserveSpans: true });
      if (!seeded.length) {
        notify("The source has no editable lyric lines.", true);
        return;
      }
      sectionSeed.current = undefined;
      if (!manualStart) setDraftAutomation({ uri: track.uri, paused: true });
      if (!activeReview) setCheckedSource({ uri: draft.uri, basedOn: sourceLyrics, lines: seeded, name });
      if (sameDraftLines(draft.lines, seeded) && (!textMode || draft.text === toText(seeded)) &&
        (!activeReview || matchesSource)) {
        setAppleOriginal(lyrics.appleOriginal);
        notify(manualStart ? `Loaded lyrics from ${name}.` : `Current source: ${name}. Auto fetch paused.`);
        return;
      }
      history.current.past = [...history.current.past.slice(-HISTORY_LIMIT), {
        lines: draft.lines, draft: { text: draft.text, metadata: draft.metadata, assist: draft.assist, appleOriginal: draft.appleOriginal },
      }];
      history.current.future = [];
      editedFor.current = track.uri;
      if (!activeReview) setDraftReview(undefined);
      replaceLines(seeded, "detect");
      setText(toText(seeded));
      setAssist(undefined);
      setMetadata(activeReview?.entries);
      setAppleOriginal(lyrics.appleOriginal);
      setCursor(cursorAt(seeded, read()));
      setGroup([]);
      setSpaces([]);
      setPicked(new Set());
      notify(manualStart ? `Loaded lyrics from ${name}.` : `Reset to ${name}. Auto fetch paused. ${MODIFIER}+Z restores the previous draft.`);
    } catch {
      if (root.isConnected && current.current.uri === draft.uri) notify("Couldn’t load source lyrics. Try again.", true);
    } finally {
      if (root.isConnected) setResettingSource(false);
    }
  };

  const tap = useCallback(
    (at?: number, timing?: DiagnosticFields) => Math.round(readTime(at, timing, "tap") + heard + offset),
    [readTime, heard, offset],
  );
  const seek = useCallback(
    (ms: number) =>
      onPlayer({ command: "seek", positionMs: Math.max(0, Math.round(ms)) }),
    [onPlayer],
  );
  const clearTimelineSelection = useCallback(() => {
    // Keep the line selection while the user positions the playhead.
    clearPicks(true);
    manualTimingCursor.current = undefined;
    const tree = root.getRootNode() as Document | ShadowRoot;
    const active = tree.activeElement;
    if (active instanceof window.HTMLElement && root.contains(active) && active.matches(shortcutFields)) {
      active.blur();
    }
    const selection = (tree as { getSelection?(): Selection | null }).getSelection?.() ?? window.getSelection();
    if (selection?.anchorNode && root.contains(selection.anchorNode)) selection.removeAllRanges();
  }, [clearPicks, root, window]);
  const seekTimeline = useCallback((ms: number) => {
    clearTimelineSelection();
    seek(ms);
  }, [clearTimelineSelection, seek]);
  const playFrom = useCallback((positionMs: number) => {
    clearTimelineSelection();
    onPlayer({ command: "playFrom", positionMs });
  }, [clearTimelineSelection, onPlayer]);
  const playUnit = useCallback(
    (at: Cursor) => {
      const unit = lines[at.line]?.units[at.unit];
      const range = unit?.start !== undefined && unit.end !== undefined
        ? { start: unit.start, end: unit.end }
        : lines[at.line] && lineSpan(lines[at.line]);
      if (!track || !here || !range || range.end <= range.start) return;
      setCursor(at);
      playClip(track.uri, Math.max(0, range.start - heard), Math.max(0, range.end - heard));
    },
    [lines, track, here, playClip, heard],
  );
  const changeSpeed = useCallback(
    (next: number) => {
      if (state.speedEnabled) void onSpeed(next).catch((error) => notify(String(error), true));
      else if (here && replayAvailable) replayCaptured(next);
    },
    [onSpeed, notify, state.speedEnabled, here, replayAvailable, replayCaptured],
  );
  const [speedDraft, setSpeedDraft] = useState<number | null>(null);
  const speedTimer = useRef(0);
  const slideSpeed = (value: number) => {
    setSpeedDraft(value);
    clearTimeout(speedTimer.current);
    speedTimer.current = window.setTimeout(() => {
      changeSpeed(value);
      speedTimer.current = window.setTimeout(() => setSpeedDraft(null), 1000);
    }, 120);
  };
  useEffect(() => () => clearTimeout(speedTimer.current), []);
  const shownSpeed = speedDraft ?? rate;

  const [keys, setKeys] = useState<KeyMap>(loadKeys);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const [editingSettings, setEditingSettings] = useState(false);
  const [predictAfterPause, setPredictAfterPause] = useState(() => readStorage(PREDICT_AFTER_PAUSE_KEY) === "1");
  const [replayOnDoubleClick, setReplayOnDoubleClick] = useState(() => readStorage(REPLAY_ON_DOUBLE_CLICK_KEY) !== "0");
  const [timingAssistance, setTimingAssistance] = useState(() => readTimingAssistance(readStorage(timingAssistanceKey)));
  const changeTimingAssistance = useCallback((next: TimingAssistance) => {
    setTimingAssistance(next);
    writeStorage(timingAssistanceKey, JSON.stringify(next));
  }, []);
  const snapTimingKeys = timingAssistance.mode === "beat";

  // The list holds still during the walkthrough so its highlights stay put.
  const touringRef = useRef(touring);
  touringRef.current = touring;
  const changeKeys = useCallback((next: KeyMap) => {
    setKeys(next);
    saveKeys(next);
  }, []);
  // Ctrl+S commits the pending draft and keeps a version now.
  const saveNow = useRef(() => {});
  saveNow.current = () => {
    if (!current.current.uri) return;
    if (track && failedSave.current === track.uri && !pendingSave.current)
      pendingSave.current = { song: track, timer: 0 };
    const written = flushDraft();
    if (failedSave.current === current.current.uri || (!written && !savedAt)) return;
    snapshot(true);
    setSavedAt(Date.now());
  };
  const selectTimingWord = useCallback((at: Cursor) => {
    manualTimingCursor.current = at;
    stateRef.current.cursor = at;
    setCursor(at);
  }, []);
  const mergeSelectedWords = useCallback((event: ReactMouseEvent, at: Cursor) => {
    if (!event.shiftKey || event.button !== 0) return false;
    event.preventDefault();
    const before = shiftClickSelection.current;
    shiftClickSelection.current = undefined;
    const selected = before?.lines === lines && before.at.line === at.line && before.at.unit === at.unit
      ? before.group
      : inGroup(at) ? group : [];
    if (selected.length < 2) return true;
    const ordered = [...selected].sort((a, b) => a.unit - b.unit);
    const first = ordered[0];
    if (!ordered.every((part, index) => part.line === at.line && part.unit === first.unit + index)) {
      notify("Select adjacent segments on one line to merge them.", true);
      return true;
    }
    setStructure(mergeSegments(lines, first, ordered.length));
    selectTimingWord(first);
    return true;
  }, [group, inGroup, lines, notify, selectTimingWord, setStructure]);
  const wordField = useRef<HTMLInputElement>(null);
  const textRedoField = useRef<HTMLInputElement>(undefined);
  const editable = !draftPreview && !textMode && lines.length > 0 && !previewing;
  const pendingTap = useRef<number | undefined>(undefined);
  const { position, showTap } = useCreatorClockState(isPlaying, heard, { enabled: editable, boundaries: rowTiming.boundaries, tapOffset: offset });
  useLayoutEffect(() => {
    const input = pendingTap.current;
    if (input === undefined) return;
    pendingTap.current = undefined;
    logCreatorTiming(window, "timing-key-render", {
      inputAtMs: window.performance.timeOrigin + input,
      renderDelayMs: window.performance.now() - input, positionMs: position,
    });
  }, [lines, position, window]);
  useEffect(() => {
    if (!editable || waiting) return;
    let copiedOnPress = false;
    let pasteShortcut: "pressed" | "pasted" | "fallback" | undefined;
    const resetClipboardKeys = () => {
      copiedOnPress = false;
      pasteShortcut = undefined;
    };
    const isClipboardShortcut = (event: KeyboardEvent) =>
      (IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
      !event.shiftKey && !event.altKey && !event.isComposing;
    const canUseLineClipboard = (event: Event) => {
      const target = event.composedPath()[0];
      return target instanceof window.Element && root.contains(target) &&
        !target.closest(`${shortcutFields}, ${shortcutOverlays}`) &&
        !root.querySelector(".ttml-menu, .ttml-dialog");
    };
    const pasteDestination = () => {
      const lastPicked = pickedFrom.current;
      const index = pickedRef.current.has(lastPicked) ? lastPicked : stateRef.current.cursor.line;
      return linesRef.current[index] ? index : undefined;
    };
    const onCopyKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "c") return;
      const released = event.type === "keyup";
      if (released && copiedOnPress) {
        copiedOnPress = false;
        return;
      }
      if (!isClipboardShortcut(event) || event.repeat) return;
      if (!canUseLineClipboard(event)) return;
      const tree = root.getRootNode() as Node & { getSelection?(): Selection | null };
      const selection = tree.getSelection?.() ?? window.getSelection();
      if (selection?.toString()) return;

      const { cursor } = stateRef.current;
      const lines = linesRef.current;
      const selected = selectedLineIndexes(lines, pickedRef.current, cursor.line).map(index => lines[index]);
      const text = selected.map(textOf).join("\n");
      if (!text) return;
      // Spotify's desktop client may consume the press and deliver only the release.
      copiedOnPress = !released;
      event.preventDefault();
      event.stopImmediatePropagation();
      copiedLines.current = { text, lines: selected };
      void host.copyText(text, window).then(
        () => notify("Lyrics copied."),
        () => notify("Lyrics copied within Creator."),
      );
    };
    const onPasteKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "v") return;
      if (event.type === "keydown") {
        if (event.repeat || !isClipboardShortcut(event) || !canUseLineClipboard(event)) return;
        pasteShortcut = "pressed";
        // Leave the browser's native paste available while blocking Spotify's shortcut handlers.
        event.stopImmediatePropagation();
        return;
      }
      const press = pasteShortcut;
      pasteShortcut = undefined;
      if (press === "pasted") {
        event.stopImmediatePropagation();
        return;
      }
      if (press !== "pressed" && !isClipboardShortcut(event)) return;
      if (!canUseLineClipboard(event)) return;
      const after = pasteDestination();
      const copied = copiedLines.current;
      if (after === undefined || !copied) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pasteShortcut = "fallback";
      insertCopiedLines(after, copied.lines);
    };
    const onPaste = (event: ClipboardEvent) => {
      if (!canUseLineClipboard(event)) return;
      if (pasteShortcut === "fallback") {
        pasteShortcut = undefined;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      const text = event.clipboardData?.getData("text/plain").replace(/\r\n?/g, "\n");
      if (!text) return;
      const copied = copiedLines.current;
      const copies = copied?.text === text ? copied.lines : parseText(text, { bareSections: true });
      const after = pasteDestination();
      if (after === undefined || !copies.length) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      pasteShortcut = "pasted";
      insertCopiedLines(after, copies);
    };
    const resetPasteAfterClick = () => { if (pasteShortcut === "fallback" || pasteShortcut === "pasted") pasteShortcut = undefined; };
    window.addEventListener("keydown", onCopyKey, true);
    window.addEventListener("keyup", onCopyKey, true);
    window.addEventListener("keydown", onPasteKey, true);
    window.addEventListener("keyup", onPasteKey, true);
    window.addEventListener("paste", onPaste, true);
    window.addEventListener("pointerdown", resetPasteAfterClick, true);
    window.addEventListener("blur", resetClipboardKeys);
    return () => {
      window.removeEventListener("keydown", onCopyKey, true);
      window.removeEventListener("keyup", onCopyKey, true);
      window.removeEventListener("keydown", onPasteKey, true);
      window.removeEventListener("keyup", onPasteKey, true);
      window.removeEventListener("paste", onPaste, true);
      window.removeEventListener("pointerdown", resetPasteAfterClick, true);
      window.removeEventListener("blur", resetClipboardKeys);
    };
  }, [editable, waiting, host, insertCopiedLines, notify, root, window]);
  useLayoutEffect(() => {
    const insertEmDash = (event: KeyboardEvent) => {
      const minus = event.key === "-" || (IS_MAC && event.key === "\u2013");
      if (!minus || !event.altKey || event.ctrlKey || event.metaKey ||
        event.shiftKey || event.isComposing) return;
      const field = event.composedPath()[0];
      if (!(field instanceof window.HTMLInputElement || field instanceof window.HTMLTextAreaElement) ||
        field.disabled || field.readOnly || !root.contains(field) ||
        !field.closest(".ttml-creator") || !field.matches(":focus")) return;
      const { selectionStart, selectionEnd } = field;
      if (selectionStart === null || selectionEnd === null) return;

      event.preventDefault();
      event.stopImmediatePropagation();
      const dash = "\u2014";
      // Native text insertion preserves the field's undo history.
      if (document.execCommand?.("insertText", false, dash)) return;
      field.setRangeText(dash, selectionStart, selectionEnd, "end");
      field.dispatchEvent(new window.InputEvent("input", {
        bubbles: true, composed: true, inputType: "insertText", data: dash,
      }));
    };
    window.addEventListener("keydown", insertEmDash, true);
    return () => window.removeEventListener("keydown", insertEmDash, true);
  }, [document, root, window]);
  useLayoutEffect(() => {
    if (!track || draftPreview || textMode || previewing || waiting) return;
    const pressed = new Map<string, "draft" | "text" | "outside">();
    let lastTextHistory: { target: EventTarget; type: string; timestamp: number } | undefined;
    const isTextInput = (target: EventTarget | null): target is HTMLInputElement =>
      target instanceof window.HTMLInputElement && /^(text|search|number|password|email|url|tel)$/.test(target.type);
    const rememberTextUndo = (event: Event) => {
      if (!isTextInput(event.target)) return;
      const type = event instanceof window.InputEvent ? event.inputType : "";
      textRedoField.current = type === "historyUndo" ? event.target : undefined;
      lastTextHistory = type === "historyUndo" || type === "historyRedo"
        ? { target: event.target, type, timestamp: event.timeStamp } : undefined;
    };
    const clearTextUndo = (event: FocusEvent) => {
      if (textRedoField.current === event.target) textRedoField.current = undefined;
    };
    const onEditShortcut = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const keyId = event.code && event.code !== "Unidentified" ? event.code : key;
      const release = event.type === "keyup";
      const press = pressed.get(keyId);
      // Focus and modifiers can change between keydown and keyup.
      if (release && press !== undefined) {
        pressed.delete(keyId);
        lastTextHistory = undefined;
        if (press === "draft") event.preventDefault();
        if (press !== "outside") event.stopImmediatePropagation();
        return;
      }
      if (key !== "z" && key !== "y" && (key !== "a" || event.shiftKey)) return;
      if (event.isComposing || event.altKey || !(IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey)) return;

      const path = event.composedPath();
      const target = path[0] ?? null;
      const action = key === "a" ? "select-all" : key === "y" || event.shiftKey ? "redo" : "undo";
      const field = isTextInput(target) ? target : undefined;
      const emptyAdder = field?.classList.contains("ttml-chip-add") && !field.value;
      // Native text undo may already have changed the field when only keyup reaches us.
      const textHistoryRan = release && lastTextHistory?.target === target &&
        lastTextHistory.type === (action === "undo" ? "historyUndo" : "historyRedo") &&
        action !== "select-all" && event.timeStamp - lastTextHistory.timestamp < 1_000;
      lastTextHistory = undefined;
      const inEditor = target instanceof window.Element &&
        (path.includes(root) || target === document.body || target === document.documentElement ||
          path.some(node => node instanceof window.Element && node.matches(creatorPlaybarSelector))) &&
        !target.closest(editShortcutOverlays) &&
        !root.querySelector(".ttml-dialog, .lyrics-settings-backdrop");
      const native = target instanceof window.HTMLTextAreaElement ||
        (target instanceof window.HTMLElement && target.isContentEditable) ||
        (field && (action === "select-all" ? !emptyAdder
          : field.value !== field.defaultValue || (action === "redo" && textRedoField.current === field)));
      const destination = !inEditor ? "outside" : native || textHistoryRan || (event.repeat && press === "text") ? "text" : "draft";
      if (!release) pressed.set(keyId, destination);
      if (destination === "outside") return;
      event.stopImmediatePropagation();
      if (destination === "text") return;
      event.preventDefault();

      // Spotify can dispatch only keyup for a shortcut. The paired keyup above never executes it again.
      if (action === "select-all") {
        if (event.repeat || !linesRef.current.length) return;
        const tree = root.getRootNode() as Node & { getSelection?(): Selection | null };
        (tree.getSelection?.() ?? window.getSelection())?.removeAllRanges();
        setMenu(null);
        selectAllLines();
        root.querySelector<HTMLElement>(`.ttml-line[data-line="${stateRef.current.cursor.line}"]`)?.focus({ preventScroll: true });
        return;
      }
      if (!history.current[action === "redo" ? "future" : "past"].length) return;
      field?.blur();
      setMenu(null);
      if (action === "redo") redo();
      else undo();
    };
    const clearPressed = () => {
      pressed.clear();
      lastTextHistory = undefined;
    };
    root.addEventListener("input", rememberTextUndo, true);
    root.addEventListener("focusout", clearTextUndo);
    window.addEventListener("keydown", onEditShortcut, true);
    window.addEventListener("keyup", onEditShortcut, true);
    window.addEventListener("blur", clearPressed);
    return () => {
      root.removeEventListener("input", rememberTextUndo, true);
      root.removeEventListener("focusout", clearTextUndo);
      window.removeEventListener("keydown", onEditShortcut, true);
      window.removeEventListener("keyup", onEditShortcut, true);
      window.removeEventListener("blur", clearPressed);
    };
  }, [track, draftPreview, textMode, previewing, waiting, root, window, document, undo, redo, selectAllLines]);
  useEffect(() => {
    if (!editable || waiting || readStorage(TOUR_KEY)) return;
    // Seen once is enough, even if the walkthrough is never finished.
    writeStorage(TOUR_KEY, "1");
    setTouring(true);
  }, [editable, waiting]);
  const endTour = useCallback(() => {
    setTouring(false);
    writeStorage(TOUR_KEY, "1");
  }, []);
  const selectedLine = lines[cursor.line];
  const selectedUnit = selectedLine?.units[cursor.unit];
  const timingPresses = useRef(new Map<string, boolean>());
  const warnedMissingTimingPress = useRef(false);
  // Enter keeps an edit and Escape drops it; either way the keys go back
  // to timing.
  const leaveField = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape")
      event.currentTarget.value = event.currentTarget.defaultValue;
    event.currentTarget.blur();
  };
  useEffect(() => {
    const pressed = timingPresses.current;
    if (!editable || waiting) {
      pressed.clear();
      return;
    }
    const clearPressed = () => pressed.clear();
    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === " ") return;
      const release = event.type === "keyup";
      const key = event.key.toLowerCase();
      const keyId = event.code && event.code !== "Unidentified" ? event.code : key;
      const ctrl = IS_MAC ? event.metaKey : event.ctrlKey;
      const binding = showSync && !ctrl ? actionFor(keysRef.current, key) : undefined;
      const timingKey = binding === "start" || binding === "next" || binding === "end";
      if (release && pressed.has(keyId)) {
        const handled = pressed.get(keyId);
        pressed.delete(keyId);
        if (handled) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
      if (!release && timingKey && !event.repeat) pressed.set(keyId, false);
      const deleteKey = event.key === "Delete" || event.code === "Delete";
      // Spotify can deliver Delete's release without its initial keydown.
      if (release ? !deleteKey && !timingKey : deleteKey) return;
      if (event.isComposing) return;
      const target = event.composedPath()[0];
      if (!(target instanceof window.Element) || (release && !root.contains(target))) {
        return;
      }
      if (target.closest(shortcutOverlays)) return;
      if (root.querySelector(".ttml-menu, .ttml-dialog")) return;
      if (event.key === "Escape" && root.querySelector(".ttml-meta-menu")) return;
      if (target?.closest(".ttml-bar button, .ttml-spectrum button, .ttml-spectrum-footer button") && event.key === "Enter") return;
      if (
        (IS_MAC ? event.metaKey : event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "s"
      ) {
        event.preventDefault();
        event.stopPropagation();
        saveNow.current();
        return;
      }
      // Shortcuts take Cmd on macOS, where Ctrl is no modifier of ours.
      if (
        target.closest(shortcutFields) ||
        event.altKey ||
        (IS_MAC ? event.ctrlKey : event.metaKey)
      ) {
        return;
      }
      if (release && timingKey) {
        // A swallowed keydown has no known timestamp. Using keyup would add the key hold time.
        logCreatorTiming(window, "timing-key-missed", { action: binding, inputAtMs: window.performance.timeOrigin + event.timeStamp });
        if (here && !warnedMissingTimingPress.current) {
          warnedMissingTimingPress.current = true;
          notify("Creator missed the timing key press. If this repeats, rebind the shortcut under Creator Settings > Controls.", true);
        }
        return;
      }
      const lines = linesRef.current;
      const { cursor } = stateRef.current;
      const erase = deleteKey || event.key === "Backspace";
      const words = groupRef.current,
        gaps = spacesRef.current;
      const pickedLines = pickedRef.current;
      let handled = true;
      if (lockText.current && (deleteKey || (erase && (ctrl || pickedLines.size || writingRef.current)) ||
          (ctrl && key === "e") || event.key === "F2")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!ctrl && erase && pickedLines.size) {
        const next = removeLines(lines, pickedLines);
        setLines(next);
        setCursor(clampCursor(next, cursor));
        setPicked(new Set());
      } else if (
        (ctrl && erase) ||
        (!ctrl && deleteKey)
      ) {
        const next =
          words.length || gaps.length
            ? deletePicked(lines, words, gaps)
            : editUnit(lines, cursor, "");
        setLines(next);
        setCursor(clampCursor(next, cursor));
        setGroup([]);
        setSpaces([]);
      } else if (ctrl && key === "e") {
        if (writingRef.current) setInline(cursor);
        else wordField.current?.focus();
      } else if (ctrl && key === "d") {
        const indexes = selectedLineIndexes(lines, pickedLines, cursor.line);
        const after = indexes.at(-1);
        if (after === undefined) handled = false;
        else insertCopiedLines(after, indexes.map(index => lines[index]), indexes[0] === cursor.line ? cursor.unit : 0, false);
      } else if (ctrl) handled = false;
      else if (writingRef.current && erase) {
        const next =
          words.length || gaps.length
            ? deletePicked(lines, words, gaps)
            : editUnit(lines, cursor, "");
        setLines(next);
        setCursor(clampCursor(next, cursor));
        setGroup([]);
        setSpaces([]);
      } else if (event.key === "F2") {
        if (writingRef.current) setInline(cursor);
        else wordField.current?.focus();
      } else if (event.key === "Enter") {
        // Enter on a focused button presses it.
        if (target?.closest("button, a")) handled = false;
        else if (!lockText.current && writingRef.current && lines[cursor.line]?.units[cursor.unit])
          setInline(cursor);
        else addBlankLine(cursor.line);
      } else if (event.key === "Escape") {
        setGroup([]);
        setSpaces([]);
        setPicked(new Set());
      } else if (event.key === "ArrowLeft" && event.shiftKey)
        seek(read() - 3000);
      else if (event.key === "ArrowRight" && event.shiftKey)
        seek(read() + 3000);
      else if (!showSync && !event.key.startsWith("Arrow")) handled = false;
      else {
        const rtl = (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
          lineDirection(lines[cursor.line]) === "rtl";
        const arrows: Record<string, KeyAction> = {
          ArrowLeft: rtl ? "following" : "previous",
          ArrowRight: rtl ? "previous" : "following",
          ArrowUp: "lineUp",
          ArrowDown: "lineDown",
          Backspace: "clear",
        };
        const action = arrows[event.key] ?? actionFor(keysRef.current, key);
        const byLine = showSync && lineSync;
        const stepCursor = (step: 1 | -1) => byLine ? adjacentLine(lines, cursor, step)
          : step === 1 ? nextCursor(lines, cursor) : previousCursor(lines, cursor);
        if (action === "previous")
          setCursor(stepCursor(-1) ?? cursor);
        else if (action === "following")
          setCursor(stepCursor(1) ?? cursor);
        else if (action === "lineUp")
          setCursor(clampCursor(lines, { line: cursor.line - 1, unit: 0 }));
        else if (action === "lineDown")
          setCursor(clampCursor(lines, { line: cursor.line + 1, unit: 0 }));
        else if (action === "normalSpeed") changeSpeed(1);
        else if (action === "slower") changeSpeed(clampSpeed(rate - 0.05));
        else if (action === "faster") changeSpeed(clampSpeed(rate + 0.05));
        else if (!action || !here || !lines[cursor.line]) handled = false;
        else if (action === "jumpBack" || action === "jumpForward") {
          const to = stepCursor(action === "jumpBack" ? -1 : 1) ?? cursor;
          setCursor(to);
          const start = byLine ? lineSpan(lines[to.line])?.start : lines[to.line]?.units[to.unit]?.start;
          if (start !== undefined) seek(start);
        } else if (event.repeat && timingKey) handled = true;
        else if (action === "start" || action === "next" || action === "end") {
          const timing: DiagnosticFields | undefined = diagnosticLoggingEnabled() ? {
            inputAtMs: window.performance.timeOrigin + event.timeStamp,
            handlerDelayMs: window.performance.now() - event.timeStamp,
            trusted: event.isTrusted,
          } : undefined;
          const rawTime = tap(event.timeStamp, timing);
          const snapped = snapTimingKeys && beat && !event.shiftKey
            ? snapTime(beat, beatDivision, rawTime, heard, trackDuration) : undefined;
          const manual = manualTimingCursor.current === cursor;
          const at: Cursor = byLine ? { line: cursor.line, unit: 0 } : manual ? cursor : timingCursor(lines, cursor, rawTime);
          const logTap = (timed: CreatorLine[], stampMs: number, next?: Cursor) => {
            if (timed !== lines) {
              showTap(rawTime);
              if (timing) pendingTap.current = event.timeStamp;
            }
            if (!timing) return;
            const unit = timed[at.line]?.units[at.unit];
            logCreatorTiming(window, "timing-key", {
              ...timing, action, line: at.line, unit: at.unit, part: at.part,
              tapOffsetMs: offset, lyricOffsetMs: heard, tapMs: rawTime, stampMs,
              startMs: byLine ? timed[at.line]?.lineTiming?.start : at.part ? unit?.romanStarts?.[at.part - 1] : unit?.start,
              endMs: byLine ? timed[at.line]?.lineTiming?.end : unit?.end,
              nextStartMs: next && (byLine ? timed[next.line]?.lineTiming?.start : next.part ? timed[next.line]?.units[next.unit]?.romanStarts?.[next.part - 1]
                : timed[next.line]?.units[next.unit]?.start), changed: timed !== lines,
            });
          };
          if (byLine && hasWordTiming(lines[at.line])) {
            notify("This line has word timing. Use Word sync or clear this line's timing first.");
          } else if (!byLine && action === "start") {
            const time = snapped ?? rawTime;
            const timed = markStart(lines, at, time, predictAfterPause && snapped === undefined);
            logTap(timed, time);
            if (timed !== lines) {
              scrolledAt.current = Date.now();
              timingScrollFromLine.current ??= cursor.line;
            }
            setLines(timed, at);
            if (at !== cursor) {
              stateRef.current.cursor = at;
              setCursor(at);
            }
          } else {
            const unit = lines[at.line]?.units[at.unit];
            const start = byLine ? lines[at.line].lineTiming?.start
              : (at.part ? unit?.romanStarts?.[at.part - 1] : undefined) ?? unit?.start;
            // Keep the raw tap when snapping would collapse a short word or line.
            const collapse = action !== "start" && snapped !== undefined && start !== undefined && rawTime > start && snapped <= start;
            const stamp = collapse ? rawTime : snapped ?? rawTime;
            const time = byLine ? Math.max(0, Math.min(stamp, trackDuration || Infinity)) : stamp;
            const result = byLine ? markLine(lines, at, action, time)
              : action === "next" ? markNext(lines, at, time) : markEnd(lines, at, time);
            if (byLine && result.lines === lines && unit)
              notify(start === undefined ? "Start this line first." : "End the line after its start.");
            logTap(result.lines, time, action === "next" ? result.cursor : undefined);
            if (result.lines !== lines) {
              scrolledAt.current = Date.now();
              timingScrollFromLine.current ??= cursor.line;
            }
            setLines(result.lines, at);
            if (manual) manualTimingCursor.current = result.cursor;
            stateRef.current.cursor = result.cursor;
            setCursor(result.cursor);
          }
        } else if (action === "replay") {
          const line = lines[cursor.line];
          const before = lines[cursor.line - 1];
          const from =
            (line && lineSpan(line)?.start) ??
            (before && lineSpan(before)?.end) ??
            read();
          seek(from - 2000);
        } else if (action === "clear") {
          if (byLine && hasWordTiming(lines[cursor.line])) notify("Switch to Word sync to clear word timing.");
          else setLines(byLine ? clearLines(lines, new Set([cursor.line])) : clearTiming(lines, cursor), cursor);
        } else handled = false;
      }

      if (handled) {
        event.preventDefault();
        if (timingKey) {
          if (!release && !event.repeat) pressed.set(keyId, true);
          event.stopImmediatePropagation();
        } else event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("blur", clearPressed);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      window.removeEventListener("blur", clearPressed);
    };
  }, [
    editable,
    waiting,
    showSync,
    lineSync,
    here,
    showTap,
    tap,
    read,
    offset,
    seek,
    setLines,
    addBlankLine,
    insertCopiedLines,
    changeSpeed,
    notify,
    predictAfterPause,
    snapTimingKeys,
    beat,
    beatDivision,
    heard,
    trackDuration,
    rate,
    root,
    window,
  ]);

  const list = useRef<HTMLDivElement>(null);
  const [lineList, setLineList] = useState<HTMLDivElement | null>(null);
  const attachLineList = useCallback((element: HTMLDivElement | null) => {
    list.current = element;
    setLineList(element);
  }, []);
  const windowRows = editable && lines.length >= WINDOWED_DRAFT_LINES && typeof IntersectionObserver !== "undefined";
  const [nearRows, setNearRows] = useState<ReadonlySet<number>>(new Set());
  const rowHeights = useRef(new Map<number, number>());
  useEffect(() => {
    rowHeights.current.clear();
    setNearRows(new Set());
  }, [track?.uri, windowRows]);
  useEffect(() => {
    if (!windowRows || !lineList) return;
    const near = new Set<number>();
    const observer = new window.IntersectionObserver((entries) => {
      if (!lineList.isConnected) return;
      let changed = false;
      for (const { target, boundingClientRect, isIntersecting } of entries) {
        if (target.parentElement !== lineList) continue;
        const row = target as HTMLElement;
        const index = Number(row.dataset.line);
        if (row.classList.contains("ttml-card") && boundingClientRect.height > 0) {
          rowHeights.current.set(index, boundingClientRect.height);
        }
        if (isIntersecting === near.has(index)) continue;
        changed = true;
        if (isIntersecting) near.add(index);
        else near.delete(index);
      }
      if (changed) setNearRows(new Set(near));
    }, { root: lineList, rootMargin: "240px 0px" });
    // Cards and placeholders swap DOM nodes as they enter and leave the viewport.
    const changes = new window.MutationObserver(records => {
      for (const { addedNodes, removedNodes } of records) {
        for (const node of removedNodes) if (node instanceof window.Element) observer.unobserve(node);
        for (const node of addedNodes) {
          if (node instanceof window.Element && node.hasAttribute("data-line")) observer.observe(node);
        }
      }
    });
    setNearRows(new Set());
    lineList.querySelectorAll(":scope > [data-line]").forEach(row => observer.observe(row));
    changes.observe(lineList, { childList: true });
    return () => { changes.disconnect(); observer.disconnect(); };
  }, [windowRows, lines.length, track?.uri, lineList, window]);
  const glide = useRef(0);
  const reduceMotion = !!state.settings.reduce_motion;
  const centre = useCallback(
    (index: number, instant = false, showWord = false) => {
      const container = list.current;
      const line = container?.querySelector<HTMLElement>(
        `[data-line="${index}"]`,
      );
      if (!container || !line) return;
      cancelAnimationFrame(glide.current);
      const box = container.getBoundingClientRect();
      const target = (showWord && line.querySelector<HTMLElement>(".ttml-unit[aria-current='true']")) || line;
      const row = target.getBoundingClientRect();
      const from = container.scrollTop;
      const to = Math.max(
        0,
        Math.min(
          container.scrollHeight - container.clientHeight,
          from + (row.top - box.top - (box.height - row.height) / 2) / editorScale,
        ),
      );
      if (instant || reduceMotion || Math.abs(to - from) < 1) {
        container.scrollTop = to;
        return;
      }
      const start = performance.now();
      const step = (time: number) => {
        const t = Math.min(1, (time - start) / GLIDE_MS);
        const eased = 1 - Math.pow(1 - t, 3);
        container.scrollTop = from + (to - from) * eased;
        if (t < 1) glide.current = requestAnimationFrame(step);
      };
      glide.current = requestAnimationFrame(step);
    },
    [reduceMotion, editorScale],
  );
  useEffect(() => () => cancelAnimationFrame(glide.current), []);
  // A line picked with the mouse is already in view; scrolling it to the
  // middle would move the word away from the pointer.
  const clickedLine = useRef<number | undefined>(undefined);
  const shownWord = useRef<(Cursor & { start: number }) | null>(null);
  useLayoutEffect(() => {
    if (draftPreview || previewing) {
      previewReturn.current = "position";
      shownWord.current = null;
      return;
    }
    if (!previewReturn.current || !editable || !here || !list.current) return;
    if (previewReturn.current === "position") {
      previewReturn.current = "centering";
      manualTimingCursor.current = undefined;
      timingScrollFromLine.current = undefined;
      const position = read();
      const at = cursorAt(lines, position, rowTiming.spans);
      const part = syncRoman ? rowTiming.readings[at.line]?.[at.unit]?.timings.findIndex(
        timing => position >= timing.start && position < timing.end) : undefined;
      setCursor(part !== undefined && part > 0 ? { ...at, part } : at);
      return;
    }
    // The selected line is now rendered, including in windowed drafts.
    previewReturn.current = undefined;
    clickedLine.current = cursor.line;
    centre(cursor.line, true, true);
  }, [draftPreview, previewing, editable, here, lines, read, cursor, centre, rowTiming, syncRoman]);
  useEffect(() => {
    const alreadyVisible = clickedLine.current === cursor.line;
    clickedLine.current = undefined;
    if (alreadyVisible) return;
    if (touringRef.current || timingScrollFromLine.current !== undefined) return;
    centre(cursor.line);
  }, [cursor.line, centre]);
  useEffect(() => {
    if (timingScrollFromLine.current === undefined) return;
    if (touringRef.current) {
      timingScrollFromLine.current = undefined;
      return;
    }
    // Keep focus and layout work out of the timing key's event handler.
    const frame = window.requestAnimationFrame(() => {
      const fromLine = timingScrollFromLine.current;
      if (fromLine === undefined || stateRef.current.cursor !== cursor) return;
      timingScrollFromLine.current = undefined;
      const container = list.current;
      if (!container) return;
      const word = container.querySelector<HTMLElement>(`.ttml-line[data-line="${cursor.line}"] .ttml-unit[aria-current='true']`);
      const active = focused();
      if (word && active !== word && active?.matches(".ttml-unit") && container.contains(active)) {
        word.focus({ preventScroll: true });
      }
      if (fromLine !== cursor.line) {
        centre(cursor.line, true, true);
        return;
      }
      if (!word) return;
      const viewport = container.getBoundingClientRect();
      const selection = word.getBoundingClientRect();
      if (selection.top < viewport.top || selection.bottom > viewport.bottom) {
        centre(cursor.line, true, true);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [lines, cursor, centre, window]);

  // Overlapping lines sing together, including backing vocals.
  const liveWords = useMemo(() => singingAt(lines, rowTiming.spans, position), [lines, rowTiming, position]);
  const { playingLine, followLine } = liveWords;
  const liveWord = useMemo(() => {
    const shown = shownWord.current;
    const found = liveWords.latest;
    // The clock can step back a few ms; only a real seek lights an earlier word.
    if (
      shown &&
      found &&
      found.start < shown.start &&
      shown.start - position < 250
    )
      return shown;
    shownWord.current = found;
    return found;
  }, [liveWords, position]);
  const [peaks, setPeaks] = useState<{
    uri: string;
    values: Uint8Array;
  } | null>(null);
  const recordedPeaks = useRecordedWaveform(barSlot && trackUri !== spectrumAudioUri ? trackUri : undefined, track?.duration_ms, WAVEFORM_BUCKETS);
  const waveformPeaks = useMemo(() => {
    const fallback = peaks && peaks.uri === trackUri ? peaks.values : undefined;
    return recordedPeaks?.map((peak, index) => peak || fallback?.[index] || 0) ?? fallback ?? null;
  }, [peaks, recordedPeaks, trackUri]);
  const [spectrogram, setSpectrogram] = useState(
    () => readStorage(SPECTROGRAM_KEY) === "1",
  );
  const spectrogramId = useId();
  const [tourSpectrum, setTourSpectrum] = useState(false);
  const spectrumOpen = spectrogram || tourSpectrum;
  const showSpectrogram = (on: boolean) => {
    setTourSpectrum(false);
    setSpectrogram(on);
    writeStorage(SPECTROGRAM_KEY, on ? "1" : null);
  };
  useEffect(() => {
    if (!barSlot || !trackUri) return;
    let current = true;
    waveform(trackUri, WAVEFORM_BUCKETS)
      .then((values) => { if (current) setPeaks({ uri: trackUri, values }); })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [barSlot, trackUri, waveform]);
  const barSpans = useMemo(
    () =>
      lines.flatMap((_line, index) => {
        if (index !== cursor.line && !picked.has(index)) return [];
        const span = rowTiming.spans[index];
        return span ? [{ start: span.start - heard, end: span.end - heard, current: true }] : [];
      }),
    [lines, rowTiming, cursor.line, picked, heard],
  );
  const typingInCreator = () => {
    const box = focused();
    return (
      (box instanceof window.HTMLTextAreaElement ||
        (box instanceof window.HTMLInputElement &&
          /^(text|search|number|)$/.test(box.type))) &&
      !!box.closest(".ttml-creator")
    );
  };
  const [formatDialog, setFormatDialog] = useState<{ uri: string; lines: CreatorLine[]; ttml: string; report?: FormatReport; forSubmit?: boolean; baseline?: ReturnType<typeof submissionBaseline>; anchor?: DOMRect; pass?: number }>();
  const [formatChoice, setFormatChoice] = useState<{ uri: string; revision?: string; lines: CreatorLine[]; options: FormatOptions }>();
  const formatRevision = activeReview?.revision ?? revisionToResend?.revision;
  const formatOptions = useMemo(() => {
    if (!formatChoice || formatChoice.uri !== trackUri || formatChoice.revision !== formatRevision) return;
    return formatChoice.lines === lines ? formatChoice.options : { content_version: formatChoice.options.content_version };
  }, [formatChoice, trackUri, formatRevision, lines]);
  useEffect(() => {
    setFormatDialog(undefined);
    setFormatChoice(undefined);
  }, [trackUri, formatRevision]);
  useEffect(() => {
    if (formatDialog && formatDialog.lines !== lines) setFormatDialog(undefined);
    if (formatChoice?.options.disputes?.length && formatChoice.lines !== lines &&
        formatChoice.uri === trackUri && formatChoice.revision === formatRevision) {
      setFormatChoice({ ...formatChoice, lines, options: { content_version: formatChoice.options.content_version } });
    }
  }, [lines, formatDialog, formatChoice, trackUri, formatRevision]);
  // Playback doesn't pull the list away from words being worked on.
  const working =
    inline !== null ||
    menu !== null ||
    splitting !== null ||
    splittingReading !== null ||
    !!sectionEdit ||
    !!reviewingGenius ||
    !!formatDialog ||
    replacing !== null ||
    picked.size > 0 ||
    group.length > 0 ||
    spaces.length > 0 ||
    drag !== null;
  const workingRef = useRef(working);
  workingRef.current = working;
  // A double-click replays from just before a word, which can start in the
  // line above; the view stays put until playback reaches the word's line.
  const holdLine = useRef<{ line: number; revision: number; uri: string }>(undefined);
  useEffect(() => {
    if (
      followLine < 0 ||
      touringRef.current ||
      !isPlaying ||
      workingRef.current ||
      typingInCreator() ||
      Date.now() - scrolledAt.current < 3000
    )
      return;
    const hold = holdLine.current;
    if (hold && hold.uri === trackUri && hold.revision === seekRevision() && followLine < hold.line) return;
    holdLine.current = undefined;
    centre(followLine);
  }, [followLine, isPlaying, centre, seekRevision, trackUri]);
  const toured = useRef(false);
  useEffect(() => {
    if (touring) {
      toured.current = true;
      return;
    }
    if (!toured.current) return;
    toured.current = false;
    centre(isPlaying && followLine >= 0 ? followLine : cursor.line);
    // Only the walkthrough closing moves the list here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touring]);

  const issues = useMemo(() => problems(lines, lineSync), [lines, lineSync]);
  const { done, total, lineTimed, completeLines, totalLines } = useMemo(() => progress(lines), [lines]);
  const ttml = () => (songMetadata ? toTtml(colored, songMetadata, entries) : "");
  const reviewPlayback = useRef({ onPlayer, uri: playing?.uri });
  reviewPlayback.current = { onPlayer, uri: playing?.uri };
  useEffect(() => {
    if (!pendingReview || draftPreview || waiting) return;
    if (reviewPlayback.current.uri !== pendingReview.uri) {
      reviewPlayback.current.onPlayer({ command: "play", uri: pendingReview.uri });
    }
    const timeout = window.setTimeout(() => {
      if (reviewEditor.request() !== pendingReview) return;
      reviewEditor.cancel(pendingReview);
      notify("Couldn’t open the submission in Spotify. Try again.", true);
    }, 12_000);
    return () => window.clearTimeout(timeout);
  }, [pendingReview, waiting, draftPreview, reviewEditor, notify, window]);
  useEffect(() => {
    if (!pendingReview || waiting || draftPreview || playing?.uri !== pendingReview.uri) return;
    if (track?.uri !== pendingReview.uri) {
      setTrack(playing);
      return;
    }
    const { ttml: submittedTtml, submission, submitterId, positionMs } = pendingReview;
    const { uri } = track;
    if (matchesReview(activeReview, submission) && activeReview?.submitterId === submitterId) {
      if (positionMs !== undefined) {
        seek(positionMs);
        setCursor(cursorAt(linesRef.current, read()));
      }
      reviewEditor.cancel(pendingReview);
      return;
    }
    let live = true;
    void (async () => {
      const lyrics = parseLocalTtml(submittedTtml);
      const loaded = joinWords(fromLyrics(lyrics, { preserveSpans: true }));
      if (!loaded.length) throw new Error("No lyric lines found.");
      if (!submission.head_revision_id) throw new Error("The submission has no lyric revision.");
      const song = creatorTrackMeta(track);
      const metadata = reviewMetadata(song, lyrics);
      const reviewEntries = withTrackMetadata(metadata, song);
      const binding = {
        id: submission.id, uri, revision: submission.head_revision_id, submitterId, songId: submission.song_id,
        baseline: toTtml(loaded, song, reviewEntries), ttml: submittedTtml, lyrics, lines: loaded, entries: reviewEntries,
      };
      flushDraft();
      if (hasUnsavedDraft(uri)) throw new Error("Free up storage and save this draft before opening a review.");
      const previous = loadDraft(uri);
      const usingSongDraft = pendingReview.useSongDraft && !submitterId && !!previous?.lines.length && !previous.review;
      const resumeReview = pendingReview.resumeDraft && previous?.review?.submitterId === submitterId && matchesReview(previous?.review, submission);
      const fromSongDraft = usingSongDraft ? applySongDraftToReview(loaded, previous.lines) : undefined;
      if (usingSongDraft && !fromSongDraft) throw new Error("The draft's lyrics couldn't be matched to the submitted timing.");
      const resume = previous?.lines.length && resumeReview ? previous : undefined;
      if (previous && !resume) {
        await addVersion({
          uri, savedAt: Date.now(), lines: previous.lines, text: previous.text, metadata: previous.metadata, assist: previous.assist, appleOriginal: previous.appleOriginal,
        });
      }
      if (!live || reviewEditor.request() !== pendingReview) return;
      editedFor.current = uri;
      setAssist(fromSongDraft ? previous?.assist : resume?.assist);
      setAppleOriginal(undefined);
      const next = fromSongDraft ?? (resume ? resumeReviewLines(loaded, resume.lines) : loaded);
      history.current = { past: [], future: [] };
      replaceLines(next, "detect");
      setDraftReview({ id: binding.id, revision: binding.revision, submitterId });
      setText(resume?.text ?? toText(next));
      setMetadata(resume?.metadata ?? metadata);
      if (positionMs !== undefined) seek(positionMs);
      setCursor(cursorAt(next, read()));
      setTextMode(false);
      setTab("write");
      setReviewEdit(binding);
      reviewEditor.cancel(pendingReview);
      notify(usingSongDraft ? "Saved draft opened for review." : resume ? "Resumed your draft." : previous
        ? "Submission opened. Your earlier draft is in Saves." : submitterId ? "Submission opened for edits." : "Submission opened for review.");
    })().catch((error) => {
      if (!live || reviewEditor.request() !== pendingReview) return;
      reviewEditor.cancel(pendingReview);
      notify(`Couldn’t open the submission: ${String(error)}`, true);
    });
    return () => { live = false; };
  }, [pendingReview, waiting, playing, track, draftPreview, activeReview, reviewEditor, replaceLines, notify, flushDraft, read, seek]);
  const reviewTtml = useMemo(
    () => activeReview && done && songMetadata ? toTtml(lines, songMetadata, entries) : "",
    [activeReview, done, songMetadata, lines, entries],
  );
  const saveReviewTtml = useCallback(() => activeReview
    ? reviewTtmlWithEdits(activeReview, lines, entries, reviewTtml) : reviewTtml,
  [activeReview, entries, lines, reviewTtml]);
  useLayoutEffect(() => {
    const initial = initialDraft.current;
    if (!track || initial?.uri !== track.uri || lines !== linesRef.current) return;
    if (!activeReview || activeReview.submitterId || pendingReview) {
      reviewEditor.publish(undefined);
      return;
    }
    reviewEditor.publish({
      uri: track.uri,
      assist, format: formatOptions,
      songwriters: previewWriters,
      lines,
      open: !draftPreview,
      ready: done > 0 && !!songMetadata && !textMode,
      submission: {
        id: activeReview.id,
        revision: activeReview.revision,
        changed: !!reviewTtml && reviewTtml !== activeReview.baseline && !textMode,
      },
      save() {
        if (root.isConnected && lines === linesRef.current) flushDraft();
        return saveReviewTtml();
      },
    });
  }, [reviewEditor, activeReview, pendingReview, reviewTtml, songMetadata, previewWriters, textMode, flushDraft, lines, track, done, draftPreview, root, saveReviewTtml, formatOptions, assist]);
  useLayoutEffect(() => () => reviewEditor.closeDraft(), [reviewEditor]);
  const [editingMeta, setEditingMeta] = useState(false);
  const changeMetadata = (next: MetaEntry[]) => {
    setMetadata(next);
    const author = next.filter(
      (entry) =>
        AUTHOR_KEYS.includes(entry.key) &&
        entry.values.some((value) => value.trim()),
    );
    // Clearing one song's fields keeps the author for the next song.
    if (author.length) writeStorage(AUTHOR_KEY, JSON.stringify(author));
  };

  const [exporting, setExporting] = useState(false);
  const exportMenu = useRef<HTMLSpanElement>(null);
  useCreatorMenuDismiss(exporting, () => setExporting(false), exportMenu);
  const download = (format: ExportFormat | "ttml" = "ttml") => {
    if (!track) return;
    setExporting(false);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([format === "ttml" ? ttml() : exportLyrics(format, lines)], {
        type: format === "ttml" ? "application/ttml+xml" : "text/plain",
      }),
    );
    link.download = fileName(creatorTrackMeta(track)).replace(/\.ttml$/, `.${format}`);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };
  const importFile = async (file: File) => {
    if (lockText.current) return;
    if (file.size > 2_000_000) return notify("Lyric file exceeds 2 MB", true);
    const format = formatOf(file.name);
    const previous = current.current;
    try {
      const source = await file.text();
      const parsed = (WORD_FORMATS as readonly string[]).includes(format)
        ? parseWordFormat(format as WordFormat, source)
        : fromLyrics(await onParse(file.name, source, track));
      if (!root.isConnected || lockText.current) return;
      if (current.current !== previous) return notify("The draft changed while the file was loading. Import it again.", true);
      if (!parsed.length)
        return notify(`No lyrics found in ${file.name}.`, true);
      setAssist(undefined);
      const next = format === "ttml" || format === "xml" ? joinWords(parsed) : prepareNewDraft(parsed);
      if (track && !activeReview && next.some(line => line.part && !line.singer)) {
        sectionSeed.current = { uri: track.uri, lines: next, text: toText(next), automatic: false };
      }
      history.current.past = [...history.current.past.slice(-HISTORY_LIMIT), {
        lines: previous.lines, draft: { text: previous.text, metadata: previous.metadata, assist: previous.assist, appleOriginal: previous.appleOriginal },
      }];
      history.current.future = [];
      if (!activeReview) {
        setReviewEdit(undefined);
        setDraftReview(undefined);
      }
      editedFor.current = track?.uri;
      setAppleOriginal(undefined);
      replaceLines(next, "detect");
      setText(toText(next));
      setTextMode(false);
      setCursor({ line: 0, unit: 0 });
      notify(
        `Imported ${parsed.length} line${parsed.length === 1 ? "" : "s"} from ${file.name}. Ctrl+Z undoes it.`,
      );
    } catch (error) {
      notify(`Couldn't read ${file.name}: ${String(error)}`, true);
    }
  };
  // A lyric file dropped anywhere while the creator is open belongs in the
  // creator, not in the song's saved lyrics, where the app sends drops.
  const importRef = useRef(importFile);
  importRef.current = importFile;
  useEffect(() => {
    if (draftPreview) return;
    const carriesFile = (event: DragEvent) =>
      !!event.dataTransfer?.types.includes("Files");
    const over = (event: DragEvent) => {
      if (!carriesFile(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const drop = (event: DragEvent) => {
      if (!carriesFile(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const file = event.dataTransfer?.files[0];
      if (file) void importRef.current(file);
    };
    window.addEventListener("dragover", over, true);
    window.addEventListener("drop", drop, true);
    return () => {
      window.removeEventListener("dragover", over, true);
      window.removeEventListener("drop", drop, true);
    };
  }, [draftPreview]);
  const importPicker = useRef<HTMLInputElement>(null);
  const pickImport = () => importPicker.current?.click();
  const importInput = (
    <input
      ref={importPicker}
      type="file"
      hidden
      accept=".ttml,.xml,.lrc,.qrc,.yrc,.lys,.eslrc"
      aria-label="Lyric file to import"
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void importFile(file);
      }}
    />
  );
  const copy = () =>
    void host.copyText(ttml(), window).then(
      () => notify("TTML copied."),
      () => notify("Couldn't copy the TTML.", true),
    );
  const apply = () => {
    if (!track || !here) return;
    flushDraft();
    void onApply(track, fileName(creatorTrackMeta(track)), ttml());
  };
  const [submitting, setSubmitting] = useState(false);
  const submittable = !!track?.id && (!track.is_local || !!(here ? localIsrc : track.spotify?.isrc));
  const checkingSubmission = !!formatDialog?.forSubmit;
  const uploadCheck = useUploadReview(revisionToResend ? undefined : formatDialog?.baseline);
  const syncComparison = useSyncComparison(formatDialog?.baseline, formatDialog?.ttml ?? "");
  const submitLabel = checkingSubmission ? "Cancel submitting" : revisionToResend ? "Resend for review" : "Submit to Lyssna";
  const unchangedRevision = !!revisionToResend && !!activeReview && reviewTtml === activeReview.baseline;
  const submissionTtml = () => revisionToResend ? saveReviewTtml() || ttml() : ttml();
  const formatArtists = useMemo(() => track?.artists.map(artist => artist.name), [track]);
  const formatContext = {
    title: track?.name,
    artists: formatArtists,
    spotify: track?.is_local ? undefined : track?.id,
    isrc: track?.is_local && here ? localIsrc : track?.spotify?.isrc ?? appleOriginal?.isrc,
    submission: formatDialog?.forSubmit ? revisionToResend?.id : activeReview?.id ?? revisionToResend?.id,
  };
  const liveEnabled = !automationPaused && !!done && !textMode && !reviewing && !resettingSource &&
    initialDraft.current?.uri === trackUri && lines === linesRef.current;
  const liveTtml = useMemo(() => liveEnabled && songMetadata ? toTtml(colored, songMetadata, entries) : "",
    [liveEnabled, colored, songMetadata, entries]);
  const liveFormat = useLiveFormatting(trackUri, formatRevision, liveTtml, formatContext, formatOptions,
    !!formatDialog || submitting);
  const explicit = songMetadata?.spotifyFields?.some(field => field.key === "explicit" && field.values.includes("true"));
  // A restored undo snapshot should stay restored. Never apply stale results
  // to a newer draft, or automatically rewrite a disputed submission.
  const corrected = useRef(new WeakSet<CreatorLine[]>());
  const correctionPasses = useRef(new WeakMap<CreatorLine[], number>());
  const applyFormatting = (report: FormatReport, options: FormatOptions) => {
    if (automationPaused || !track || !songMetadata || lines !== linesRef.current || submitting || draftPreview || resettingSource) return;
    const pick = automation.explicit && report.needs_version && explicit && !options.content_version && !formatChoice;
    const passes = correctionPasses.current.get(lines) ?? 0;
    const fixes = automation.format && passes < 3 && !textMode && !textLocked && !options.disputes?.length && !corrected.current.has(lines)
      ? autoFix(lines, report, !done) : undefined;
    if (fixes) {
      corrected.current.add(lines);
      setLines(fixes.lines);
      if (linesRef.current !== lines) {
        // Automatic formatting can finish before Genius. Advance only an
        // untouched seed so user edits still invalidate late section results.
        const seed = sectionSeed.current;
        if (seed?.uri === track.uri && seed.text === text && matchesSectionSeed(seed.lines, lines)) {
          sectionSeed.current = { ...seed, lines: linesRef.current, automatic: false };
        }
        record(["auto_format"]);
        correctionPasses.current.set(linesRef.current, passes + 1);
        notify(`Fixed ${fixes.fixed} formatting ${fixes.fixed === 1 ? "problem" : "problems"}. ${MODIFIER}+Z to undo.`);
      }
    }
    const next = linesRef.current;
    if (pick) setFormatChoice({ uri: track.uri, revision: formatRevision, lines: next,
      options: { ...options, content_version: "explicit" } });
    if (!formatDialog || (!pick && next === lines)) return;
    // Check the exact corrected export again before allowing submission.
    const xml = next === lines ? formatDialog.ttml : !done ? untimedFormatTtml(next) : toTtml(withColors(next), songMetadata, entries);
    setFormatDialog({ ...formatDialog, lines: next, ttml: next !== lines && activeReview
      ? reviewTtmlWithEdits(activeReview, next, entries, xml) : xml, report: undefined, pass: (formatDialog.pass ?? 0) + 1 });
  };
  useEffect(() => {
    const report = liveFormat.report;
    if (!report || draftPreview || working || formatDialog) return;
    const apply = () => applyFormatting(report, formatOptions ?? {});
    if (!typingInCreator()) return apply();
    // Leaving a text field need not trigger another render or format check.
    let frame = 0;
    const retry = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (!typingInCreator() && !workingRef.current) {
          window.removeEventListener("focusout", retry, true);
          apply();
        }
      });
    };
    window.addEventListener("focusout", retry, true);
    return () => {
      window.removeEventListener("focusout", retry, true);
      window.cancelAnimationFrame(frame);
    };
  }, [liveFormat.report, draftPreview, working, formatDialog, formatOptions, explicit, lines, textLocked, automation.format, automation.explicit, window, submitting]);
  const checkSubmission = () => {
    if (!track || submitting || formatDialog) return;
    const baseline = submissionBaseline(host, track, state.lyrics_uri === track.uri ? sourceLyrics : undefined,
      appleOriginal, revisionToResend?.revision,
      activeReview && activeReview.revision === revisionToResend?.revision ? activeReview.lyrics : undefined,
      here ? localIsrc : undefined);
    setFormatDialog({ uri: track.uri, lines, ttml: submissionTtml(), forSubmit: true, baseline });
  };
  const submit = async () => {
    const { review } = uploadCheck;
    if (!track || submitting || !formatDialog?.forSubmit || formatDialog.uri !== track.uri ||
        formatDialog.lines !== linesRef.current) return;
    if (!revisionToResend && !review) return;
    const upload = formatDialog.ttml;
    if (submissionTtml() !== upload) {
      setFormatDialog(undefined);
      notify("The draft changed. Click Submit again to check the latest version.", true);
      return;
    }
    setFormatDialog(undefined);
    flushDraft();
    const submitted = current.current;
    setSubmitting(true);
    try {
      const hints = assistHints(submitted.assist, lines, upload);
      const feedback = revisionToResend
        ? await resendSync(revisionToResend, { id: track.id, isrc: track.is_local && here ? localIsrc : track.spotify?.isrc },
          upload, formatOptions, hints)
        : await onSubmit(track, upload, review!, appleOriginal, formatOptions, hints);
      if (!feedback) return;
      const latest = current.current;
      const sameSong = latest.uri === track.uri;
      const unchanged = latest.text === submitted.text &&
        latest.metadata === submitted.metadata && latest.assist === submitted.assist && latest.appleOriginal === submitted.appleOriginal;
      const dismissed = (!sameSong || unchanged) && dismissSubmittedDraft(track.uri, submitted.lines);
      onSubmitted(feedback, root.isConnected && dismissed && sameSong);
    } catch (error) {
      if (error instanceof FormatFailure && current.current.uri === track.uri && linesRef.current === lines) {
        setFormatDialog({ uri: track.uri, lines, ttml: upload, report: error.check, forSubmit: true, baseline: formatDialog.baseline });
        return;
      }
      onSubmitted({ message: error instanceof Error ? error.message : String(error), approved: false, error: true });
    } finally {
      setSubmitting(false);
    }
  };

  const [saves, setSaves] = useState<{
    songs: SavedSong[];
    versions: DraftVersion[];
  } | null>(null);
  const [olderSaves, setOlderSaves] = useState(false);
  const openSaves = () => {
    if (flushDraft()) snapshot(false);
    setOlderSaves(false);
    setSaves({ songs: listDrafts(), versions: [] });
    if (track)
      void listVersions(track.uri).then(
        (versions) => setSaves((open) => open && { ...open, versions }),
        () => {},
      );
  };
  const restore = (version: DraftVersion) => {
    if (lockText.current) return;
    setReviewEdit(undefined);
    setDraftReview(undefined);
    setAssist(version.assist);
    setAppleOriginal(version.appleOriginal);
    loadSourceLines(version.lines);
    setText(version.text);
    if (version.metadata) setMetadata(version.metadata);
    setCursor({ line: 0, unit: 0 });
    setSaves(null);
    notify(`Restored the save from ${savedLabel(version.savedAt)}.`);
  };
  const forget = (song: SavedSong) => {
    if (song.uri === track?.uri) {
      flushDraft(false);
      versions.current = { changed: false };
      setSavedAt(undefined);
    }
    void deleteSaves(song.uri).then(() =>
      setSaves(
        (open) =>
          open && {
            songs: open.songs.filter((saved) => saved.uri !== song.uri),
            versions: song.uri === track?.uri ? [] : open.versions,
          },
      ),
    ).catch(() => notify("Could not delete all saves. Check storage and try again.", true));
  };
  const savesDialog = saves && (
    <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(() => setSaves(null))}>
      <div
        className="ttml-dialog ttml-saves"
        role="dialog"
        aria-label="TTML saves"
        onClick={(event) => event.stopPropagation()}
      >
        <header>
          <h3>Saves</h3>
          <button onClick={() => setSaves(null)} aria-label="Close saves">
            <X size={16} />
          </button>
        </header>
        <p className="ttml-hint">
          Drafts save automatically. A dated version is kept every 10 minutes,
          whenever you leave a song and when you press {IS_MAC ? "Cmd" : "Ctrl"}
          +S, up to 10 per song.
        </p>
        {track && (
          <section>
            <h4>Versions of {track.name}</h4>
            {saves.versions.length ? (
              <ul>
                {saves.versions
                  .slice(0, olderSaves ? undefined : 2)
                  .map((version) => (
                    <li key={version.id ?? version.savedAt}>
                      <span>
                        <strong>{savedLabel(version.savedAt)}</strong>
                        <small>
                          {version.lines.length} line
                          {version.lines.length === 1 ? "" : "s"}
                        </small>
                      </span>
                      <button disabled={textLocked} onClick={() => restore(version)}>Restore</button>
                    </li>
                  ))}
                {saves.versions.length > 2 && (
                  <li className="ttml-saves-more">
                    <button
                      aria-expanded={olderSaves}
                      onClick={() => setOlderSaves(!olderSaves)}
                    >
                      {olderSaves
                        ? "Hide older versions"
                        : `${saves.versions.length - 2} older version${saves.versions.length === 3 ? "" : "s"}`}
                      <ChevronDown
                        size={15}
                        className={olderSaves ? "open" : ""}
                      />
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="ttml-hint">No earlier versions yet.</p>
            )}
          </section>
        )}
        <section>
          <h4>Saved songs</h4>
          {saves.songs.length ? (
            <ul>
              {saves.songs.map((saved) => (
                <li
                  key={saved.uri}
                  className={saved.uri === track?.uri ? "current" : ""}
                >
                  <span>
                    <strong>{saved.song?.name ?? saved.uri}</strong>
                    <small>
                      {saved.song &&
                        `${saved.song.artists.map((artist) => artist.name).join(", ")} · `}
                      {saved.savedAt
                        ? `Saved ${savedLabel(saved.savedAt)}`
                        : "Saved before save times were kept"}
                    </small>
                  </span>
                  {saved.uri !== track?.uri && (
                    <button
                      disabled={!saved.song}
                      title={
                        saved.song
                          ? undefined
                          : "Play this song to open its draft"
                      }
                      onClick={() => {
                        if (saved.song) setTrack(saved.song);
                        setSaves(null);
                      }}
                    >
                      Open
                    </button>
                  )}
                  <button
                    className="danger"
                    onClick={() => forget(saved)}
                    aria-label={`Delete saves for ${saved.song?.name ?? saved.uri}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ttml-hint">Nothing saved yet.</p>
          )}
        </section>
      </div>
    </div>
  );

  const speedControl = <CreatorSpeed speed={shownSpeed} min={MIN_SPEED} max={MAX_SPEED}
    disabled={!here || (!state.speedEnabled && !replayAvailable)}
    onChange={(value) => slideSpeed(clampSpeed(value))} />;
  const changeRomanizationMode = (mode: LanguageMode) => {
    setRomanizationMode(mode);
    writeStorage(creatorRomanizationKey, mode === "off" ? null : mode);
    setInline(null);
    setMenu(null);
    setGeniusOpen(false);
    endDrag();
  };
  const romanizationControl = <label className="ttml-romanization-view">
    Romanization <CreatorRomanizationSelect mode={romanizationMode} onChange={changeRomanizationMode} />
  </label>;

  const autoRunning = automate && !reviewing && here && !draftAutomation?.paused;
  const [finishedRun, setFinishedRun] = useState<typeof draftAutomation>();
  // Later formatting checks follow each timing edit and have their own indicator.
  const loadingTasks = pendingTasks > 0 || state.lyrics_pending || draftPaused ||
    (finishedRun !== draftAutomation && liveFormat.pending);
  useEffect(() => {
    setFinishedRun(undefined);
    if (!autoRunning || loadingTasks) return;
    // Give follow-up work such as section matching time to start after seeding.
    const timer = window.setTimeout(() => setFinishedRun(draftAutomation), 300);
    return () => window.clearTimeout(timer);
  }, [autoRunning, loadingTasks, draftAutomation, window]);
  const fetching = autoRunning && (loadingTasks || finishedRun !== draftAutomation);
  const fetchStatus = fetching ? "Running automated tasks..." : autoRunning ? "Automated tasks finished" : undefined;
  const fetchIcon = fetching ? <LoaderCircle size={15} className="ttml-format-spin" />
    : autoRunning ? <Check size={15} color="#60df91" /> : <Download size={15} />;

  if (draftPreview) return null;

  if (pendingReview && (!matchesReview(activeReview, pendingReview.submission) || activeReview?.submitterId !== pendingReview.submitterId)) return (
    <section className="ttml-creator empty" aria-label="TTML Creator">
      <p role="status">Opening submitted lyrics…</p>
      {onClose && <button onClick={onClose}>Back to lyrics</button>}
    </section>
  );

  if (!track)
    return (
      <section className="ttml-creator empty" aria-label="TTML Creator">
        <Wand2 size={32} />
        <h2>TTML Creator</h2>
        <p>Play a song, then come back here to time its lyrics.</p>
        <button onClick={openSaves}>
          <History size={15} />
          Saves
        </button>
        {onClose && <button onClick={onClose}>Back to lyrics</button>}
        {savesDialog}
      </section>
    );

  return (
    <section className={`ttml-creator${playbar?.wave ? " with-playbar" : ""}`} aria-label="TTML Creator"
      data-liquid-glass={state.settings.liquid_glass || undefined}
      data-scaled={editorScale < 1 || undefined}
      style={{ zoom: editorScale, "--ttml-overlay-zoom": 1 / editorScale } as CSSProperties}>
      <header className="ttml-head">
        <div className="ttml-song">
          <small>TTML Creator</small>
          <strong title={track.name}>{track.name}</strong>
          <span>{track.artists.map((artist) => artist.name).join(", ")}</span>
        </div>
        {classic && (
          <div className="ttml-tabs" role="tablist">
            {(
              [
                ["write", "Lyrics"],
                ["sync", "Sync"],
                ["preview", "Preview"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                role="tab"
                aria-selected={tab === value}
                className={tab === value ? "active" : ""}
                disabled={value !== "write" && !lines.length}
                onClick={() => {
                  setTextMode(false);
                  setTab(value);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="ttml-actions">
          {!barSlot && onClose && <button onClick={onClose} title="Close TTML Creator" aria-label="Close TTML Creator">
            <X size={15} />
            <span className="ttml-label">Close</span>
          </button>}
          <span className="ttml-saved">
            {saveError ? "Save failed" : savedAt ? `Saved ${savedLabel(savedAt)}` : "Not saved yet"}
          </span>
          {showShortcut("saves") && <button onClick={openSaves} title="Saves and earlier versions" aria-label="Saves">
            <History size={15} />
            <span className="ttml-label">Saves</span>
          </button>}
          <button onClick={() => setEditingSettings(true)} title="Settings" aria-label="Settings">
            <Settings size={15} />
            <span className="ttml-label">Settings</span>
          </button>
          {[...hiddenShortcuts].some(shortcutAvailable) && <button type="button" aria-pressed={showAll}
            title={showAll ? "Show pinned shortcuts only" : "Show all shortcuts"}
            aria-label="Show all shortcuts" onClick={() => setShowAll(value => !value)}>
            <Ellipsis size={15} />
            <span className="ttml-label">{showAll ? "Pinned only" : "Show all"}</span>
          </button>}
          {showShortcut("metadata") && <button onClick={() => setEditingMeta(true)} title="Metadata" aria-label="Metadata">
            <Tags size={15} />
            <span className="ttml-label">Metadata</span>
          </button>}
          {showShortcut("copy") && <button onClick={copy} disabled={!done} title="Copy TTML" aria-label="Copy TTML">
            <Copy size={15} />
            <span className="ttml-label">Copy</span>
          </button>}
          {showShortcut("genius") && geniusButton}
          {showShortcut("import") && <button
            onClick={pickImport}
            disabled={textLocked}
            title="Import lyrics file (TTML, LRC, QRC, YRC, Lyricify Syllable or ESLyric)"
            aria-label="Import lyrics file"
          >
            <Upload size={15} />
            <span className="ttml-label">Import</span>
          </button>}
          {importInput}
          {showShortcut("export") && <span ref={exportMenu} className="ttml-export">
            <button
              onClick={() => setExporting(!exporting)}
              disabled={!done}
              title="Export lyrics file"
              aria-label="Export lyrics file"
              aria-expanded={exporting}
            >
              <Download size={15} />
              <span className="ttml-label">Export</span>
            </button>
            {exporting && (
              <div className="ttml-meta-menu" role="menu">
                {(["ttml", ...EXPORT_FORMATS] as const).map((format) => (
                  <button
                    key={format}
                    role="menuitem"
                      disabled={lineTimed > 0 && format !== "ttml" && format !== "lrc"}
                      title={lineTimed > 0 && format !== "ttml" && format !== "lrc" ? "This format needs word timestamps" : undefined}
                    onClick={() => download(format)}
                  >
                    {FORMAT_NAMES[format]}
                    <code>.{format}</code>
                  </button>
                ))}
              </div>
            )}
          </span>}
          {showShortcut("formatCheck") && <button disabled={!lines.length || textMode || submitting || checkingSubmission || resettingSource}
            title={textMode ? "Finish editing text before checking formatting"
              : [liveFormat.status, "Check formatting (beta). Sends draft lyrics to Lyssna for formatting review."].filter(Boolean).join("\n")}
            aria-label={`Check formatting (beta) ${liveFormat.status}`} onClick={event => setFormatDialog({
              anchor: event.currentTarget.getBoundingClientRect(),
              uri: track.uri, lines, ttml: liveTtml || (!done ? untimedFormatTtml(lines) : saveReviewTtml() || ttml()),
            })}>
            <ListChecks size={16} /><span className="ttml-label">Check</span>
            <span className="ttml-format-beta">Beta</span>{liveFormat.indicator}
          </button>}
          <button
            onClick={checkingSubmission ? () => setFormatDialog(undefined) : checkSubmission}
            disabled={!done || (!revisionToResend && !submittable) || submitting || resettingSource ||
              unchangedRevision || textMode}
            aria-label={submitLabel}
            aria-busy={submitting || checkingSubmission}
            title={
              checkingSubmission ? submitLabel : textMode ? "Finish editing text before submitting" : revisionToResend ? "Check formatting before resending to the reviewer" : submittable
                ? "Check formatting and submit to Lyssna"
                : track.is_local ? "A local file needs an ISRC match before it can be submitted" : "Play a Spotify song to submit lyrics"
            }
          >
            {checkingSubmission ? <LoaderCircle size={15} className="ttml-format-spin" /> : <Send size={15} />}
            <span className="ttml-label">{submitLabel}</span>
          </button>
          <button
            className="primary"
            onClick={apply}
            disabled={!done || !here}
            title={
              here
                ? "Save these lyrics for this song in Lyssna"
                : "Play this song to use the lyrics for it"
            }
          >
            <Save size={15} />
            Use for this song
          </button>
        </div>
      </header>

      {!here && (
        <div className="ttml-banner" role="status">
          <span>
            This draft is for <strong>{track.name}</strong>
            {playing ? (
              <>
                , but <strong>{playing.name}</strong> is playing.
              </>
            ) : (
              "."
            )}{" "}
            Timing needs the draft's song playing.
          </span>
          <button onClick={() => onPlayer({ command: "play", uri: track.uri })}>
            Play {track.name}
          </button>
          {playing && (
            <button onClick={() => setTrack(playing)}>
              Work on {playing.name}
            </button>
          )}
        </div>
      )}

      {(textMode || !lines.length) && (
        <div className="ttml-write">
          {!lines.length && !text.trim() && (
            <div className="ttml-sources" role="group" aria-label="Start from">
              <button onClick={startFromLyrics} disabled={!seedable && !manualSource} aria-busy={fetching}>
                {autoRunning ? fetchIcon : <Wand2 size={20} />}
                <strong>Current lyrics</strong>
                <small>
                  {seedHint}
                </small>
              </button>
              <button onClick={() => void fromGenius()} disabled={!track || fetchingGenius}>
                <Globe size={20} />
                <strong>
                  Lyrics from Genius
                </strong>
                <small>Load plain lyrics into the text editor</small>
              </button>
            </div>
          )}
          <p className="ttml-hint">
            One lyric line per line. Split a word into syllables with{" "}
            <kbd>|</kbd>, like <code>beau|ti|ful</code>. Wrap a background vocal
            in parentheses. Start a line with <code>v2:</code> for the second
            singer. Add section names on their own lines, such as <code>[Chorus]</code> or{" "}
            <code>[Verse 1: Artist]</code>.
          </p>
          <textarea
            dir="auto" aria-label="Lyrics text"
            readOnly={waiting}
            value={waiting && automation.lyrics && seedable && !text && !initialDraft.current?.stored
              ? sourceLyrics?.lines.map(line => line.text).join("\n") ?? "" : text}
            spellCheck={false}
            placeholder={
              "[Verse 1]\nFirst line of the song\n(background vocal)\nv2: a line the other singer takes"
            }
            onChange={(event) => {
              editedFor.current = track?.uri;
              setText(event.target.value);
            }}
          />
          <div className="ttml-write-actions">
            {showShortcut("preview") && previewToggle}
            {draftActions}
            {(lines.length > 0 || !!text.trim()) && (
              <>
                {showShortcut("seed") && <button
                  onClick={startFromLyrics}
                  disabled={!seedable && !manualSource}
                  title={seedHint}
                >
                  <Wand2 size={15} />
                  Start from current lyrics
                </button>}
              </>
            )}
            <button
              onClick={pickImport}
              title="TTML, LRC, QRC, YRC, Lyricify Syllable or ESLyric"
            >
              <Upload size={15} />
              Import file
            </button>
            <div className="ttml-row">
              {lines.length > 0 && (
                <button onClick={() => setTextMode(false)}>Cancel</button>
              )}
              <button
                className="primary"
                onClick={() => {
                  try { applyText(); }
                  catch (error) {
                    console.error("[Lyssna Lyrics] Could not apply the lyrics text:", error);
                    notify(`Couldn't apply the lyrics: ${error instanceof Error ? error.message : String(error)}`, true);
                  }
                }}
                disabled={!text.trim()}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {previewing && !textMode && (
        <div className="ttml-preview">
          {preview?.lines.length && renderPreview ? (
            <CreatorPreview lyrics={preview} playing={isPlaying} offset={heard} tapOffset={offset} track={track} render={renderPreview} />
          ) : (
            <p className="ttml-hint">Time some words to see them here.</p>
          )}
        </div>
      )}
      {editable && (
        <>
          {showSync && (
            <div className="ttml-transport">
              <button
                className="ttml-play"
                onClick={onToggle}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? (
                  <Pause size={16} fill="currentColor" />
                ) : (
                  <Play size={16} fill="currentColor" />
                )}
              </button>
              <CreatorTime playing={isPlaying} />
              <div className="ttml-tabs" role="group" aria-label="Sync mode">
                <button type="button" className={!lineSync ? "active" : ""} aria-pressed={!lineSync}
                  title="Time each word or syllable. Recommended for new syncs."
                  onClick={() => setLineSync(false)}>Word</button>
                <button type="button" className={lineSync ? "active" : ""} aria-pressed={lineSync}
                  title="Time whole lines. Existing word timings stay intact."
                  onClick={() => setLineSync(true)}>Line</button>
              </div>
              {lineSync && <span className="ttml-line-keys">
                <kbd>{keyLabel(keys.start)}</kbd> Start
                <kbd>{keyLabel(keys.next)}</kbd> Next
                <kbd>{keyLabel(keys.end)}</kbd> End
              </span>}
              <label
                className="ttml-offset"
                title="Shift every tap by this much. Negative taps earlier."
              >
                Offset
                <input
                  type="number"
                  step={1}
                  value={offsetCleared ? "" : offset}
                  aria-label="Tap offset in milliseconds"
                  onKeyDown={event => {
                    if (event.key === "Enter") leaveField(event);
                  }}
                  onChange={event => {
                    const value = event.currentTarget.valueAsNumber;
                    if (Number.isFinite(value)) changeOffset(value);
                    else setOffsetCleared(true);
                  }}
                />
                ms
              </label>
              {showShortcut("calibrate") && <button type="button" aria-haspopup="dialog" onClick={() => setCalibrating(true)}>
                Calibrate Offset
              </button>}
              {showShortcut("romanization") && romanizationControl}
              {!lineSync && showShortcut("readings") && <button
                className={`ttml-roman-toggle${syncRoman ? " active" : ""}`}
                aria-pressed={syncRoman}
                disabled={textLocked || !lines.some(hasWordRoman)}
                onClick={() => {
                  setTimeReadings(!syncRoman);
                  writeStorage(SYNC_ROMAN_KEY, syncRoman ? null : "1");
                }}
                title={
                  lines.some(hasWordRoman)
                    ? "Show each word's romanization instead of its text"
                    : "Fill in word readings or use Auto romanize first"
                }
              >
                <Languages size={15} />
                Time readings
              </button>}
              <span className="ttml-progress">
                {lineSync ? `${completeLines}/${totalLines} lines timed` : `${done}/${total} timed`}
              </span>
              {showShortcut("undo") && <button
                onClick={undo}
                title={`Undo (${MODIFIER}+Z)`}
                aria-label="Undo"
              >
                <Undo2 size={15} />
                <span className="ttml-label">Undo</span>
              </button>}
              {showShortcut("redo") && <button
                onClick={redo}
                title={IS_MAC ? "Redo (Cmd+Shift+Z)" : "Redo (Ctrl+Y)"}
                aria-label="Redo"
              >
                <Redo2 size={15} />
                <span className="ttml-label">Redo</span>
              </button>}
              {showShortcut("clearTiming") && <button
                onClick={() => setLines(clearAll(lines, textLocked))}
                disabled={!done && !lines.some(line => line.lineTiming)}
                title="Clear every timing"
                aria-label="Clear every timing"
              >
                <RotateCcw size={15} />
                <span className="ttml-label">Clear timings</span>
              </button>}
              {showShortcut("source") && !reviewing && <button
                onClick={autoFetch}
                disabled={textLocked || textMode || !here || resettingSource || submitting || fetchingGenius || fetching}
                aria-label={fetchStatus ? `Auto fetch, ${fetchStatus}` : "Auto fetch"}
                aria-busy={fetching}
                title={fetching ? fetchStatus : autoRunning ? "Automated tasks finished. Run again for this song." : "Run enabled tasks for this song"}
              >
                {fetchIcon}
                <span className="ttml-label">Auto fetch</span>
              </button>}
              {showShortcut("source") && (!reviewing || activeReview) && <button
                onClick={() => void resetToSource()}
                disabled={textLocked || !here || resettingSource || submitting}
                aria-label={resetLabel}
                aria-busy={resettingSource}
                title={currentSource ?? (activeReview ? "Restore the submitted lyrics and timing" : "Replace this draft with the best available lyric source")}
              >
                <FileInput size={15} />
                <span className="ttml-label">{resetLabel}</span>
              </button>}
            </div>
          )}
          {writing && (
            <div className="ttml-write-actions">
              <div className="ttml-row">
                {showShortcut("romanization") && romanizationControl}
                {!textLocked && <>
                {showShortcut("seed") && <button
                  onClick={startFromLyrics}
                  disabled={!seedable && !manualSource}
                  title={seedHint}
                >
                  <Wand2 size={15} />
                  Start from current lyrics
                </button>}
                {draftActions}
                {showShortcut("text") && <button onClick={openText}>
                  <Type size={15} />
                  Edit as text
                </button>}
                {showShortcut("wordRoman") && <button
                  className={wordRoman ? "active" : ""}
                  aria-pressed={wordRoman}
                  onClick={() => {
                    setWordRoman(!wordRoman);
                    writeStorage(WORD_ROMAN_KEY, wordRoman ? null : "1");
                  }}
                  title="Show a reading under each word"
                >
                  Word romanization
                </button>}
                {showShortcut("romanize") && <button
                  onClick={() => void autoRomanize()}
                  disabled={romanNote === "Romanizing…"}
                  title="Fill empty word readings for lyrics in any non-Latin script"
                >
                  <Languages size={15} />
                  Auto romanize
                </button>}
                {translateButton}
                {splitButtons}
                </>}
              </div>
              <button className="primary" onClick={() => setTab("sync")}>
                Continue to Sync
              </button>
            </div>
          )}
          {showEdit && !writing && (
            <div
              className="ttml-edit-bar"
              role="toolbar"
              aria-label="Edit lyrics"
            >
              {!textLocked && <><label className="ttml-field ttml-field-word">
                <span>
                  Word <kbd>{IS_MAC ? "⌘E" : "F2"}</kbd>
                  {!IS_MAC && <kbd>Ctrl+E</kbd>}
                </span>
                <input
                  ref={wordField}
                  key={`word:${cursor.line}:${cursor.unit}:${selectedUnit?.text ?? ""}`}
                  dir="auto" aria-label="Selected word"
                  defaultValue={selectedUnit?.text ?? ""}
                  placeholder="No word selected"
                  disabled={!selectedUnit}
                  spellCheck={false}
                  onFocus={(event) => event.currentTarget.select()}
                  onBlur={(event) =>
                    selectedUnit &&
                    event.target.value !== selectedUnit.text &&
                    commitWord(cursor, event.target.value)
                  }
                  onKeyDown={leaveField}
                />
              </label>
              <label className="ttml-field">
                <span>Reading</span>
                <input
                  key={`reading:${cursor.line}:${cursor.unit}:${selectedUnit?.roman ?? ""}`}
                  dir="auto" aria-label="Reading of the selected word"
                  defaultValue={selectedUnit?.roman ?? ""}
                  placeholder={selectedUnit && /[^\p{Script=Latin}\P{L}]/u.test(selectedUnit.text) ? "e.g. i|no|chi" : "–"}
                  title="Use | between pieces of a reading to time them separately"
                  disabled={!selectedUnit}
                  spellCheck={false}
                  onBlur={(event) =>
                    selectedUnit &&
                    event.target.value !== (selectedUnit.roman ?? "") &&
                    setLines(setUnitRoman(lines, cursor, event.target.value))
                  }
                  onKeyDown={leaveField}
                />
              </label>
              {(["translation", "romanization"] as const).map((key) => (
                <label key={key} className="ttml-field">
                  <span>
                    {key === "translation"
                      ? "Translation"
                      : "Line romanization"}
                  </span>
                  <input
                    key={`${key}:${cursor.line}:${selectedLine?.[key] ?? ""}`}
                    aria-label={`${key === "translation" ? "Translation" : "Romanization"} of line ${cursor.line + 1}`}
                    dir="auto" defaultValue={selectedLine?.[key] ?? ""}
                    placeholder="None"
                    disabled={!selectedLine}
                    spellCheck={false}
                    onBlur={(event) =>
                      selectedLine &&
                      event.target.value.trim() !== (selectedLine[key] ?? "") &&
                      setLines(
                        setLineText(
                          lines,
                          cursor.line,
                          key,
                          event.target.value.trim(),
                        ),
                      )
                    }
                    onKeyDown={leaveField}
                  />
                </label>
              ))}
              </>}
              <span className="ttml-edit-tools">
                {showShortcut("preview") && previewToggle}
                {!textLocked && <>
                {draftActions}
                {showShortcut("seed") && <button
                  onClick={startFromLyrics}
                  disabled={!seedable && !manualSource}
                  title={seedHint}
                >
                  <Wand2 size={15} />
                  Start from current lyrics
                </button>}
                {showShortcut("text") && <button onClick={openText}>
                  <Type size={15} />
                  Edit as text
                </button>}
                {showShortcut("romanize") && <button
                  onClick={() => void autoRomanize()}
                  disabled={romanNote === "Romanizing…"}
                  title="Fill empty word readings for lyrics in any non-Latin script"
                >
                  <Languages size={15} />
                  Auto romanize
                </button>}
                {translateButton}
                {splitButtons}
                </>}
              </span>
            </div>
          )}
          {romanNote && (
            <p className="ttml-hint" role="status">
              {romanNote}
            </p>
          )}
          {textLocked && <p className="ttml-hint">You can merge words and add words or lines. Turn romanization off to edit existing text.</p>}
          {pickBar}
          <div
            className="ttml-lines"
            data-dragging-lines={drag?.kind === "line" || drag?.kind === "heading" || undefined}
            ref={attachLineList}
            onClick={(event) => {
              if (
                (event.target as Element).closest(
                  `.ttml-unit, .ttml-chip, .ttml-space, ${shortcutFields}`,
                )
              )
                return;
              setGroup([]);
              setSpaces([]);
            }}
            onDragEnd={endDrag}
            onDragOverCapture={(event) => drag && scrollWhileDragging(event)}
            onWheel={() => {
              scrolledAt.current = Date.now();
              cancelAnimationFrame(glide.current);
            }}
            onTouchMove={() => {
              scrolledAt.current = Date.now();
              cancelAnimationFrame(glide.current);
            }}
          >
            {lines.map((line, lineIndex) => {
              const colors = singerColors[lineIndex];
              const sectionHeader = line.part && <div className={`ttml-part-row${dropClass(`section:${lineIndex}`)}`}
                onDragOver={(event) => {
                  if (drag?.kind === "heading") {
                    over(event, `section:${lineIndex}:before`);
                    return;
                  }
                  if (drag?.kind !== "line") return;
                  const join = canJoinSection(drag, lineIndex) && !firstHalf(event, true);
                  over(event, `section:${lineIndex}:${join ? "after" : "before"}`);
                }}
                onDrop={(event) => {
                  if (drag?.kind === "heading") landHeading(event, drag.line, lineIndex);
                  else if (drag?.kind === "line") landLines(event, drag, lineIndex, canJoinSection(drag, lineIndex) && !firstHalf(event, true));
                }}>
                <button type="button" className="ttml-part" data-section-start={lineIndex}
                  draggable={!textLocked} onDragStart={(event) => dragSection(event, lineIndex)}
                  title={textLocked ? `${MODIFIER}-click to select its lines.` : `Drag to move the header. Shift-drag to move the whole section. Click to edit. ${MODIFIER}-click to select its lines.`}
                  onClick={(event) => {
                    if (event.ctrlKey || event.metaKey || event.shiftKey) selectSection(lineIndex);
                    else editSection(lineIndex);
                  }} onContextMenu={(event) => {
                    event.preventDefault();
                    setMenu({ x: event.clientX, y: event.clientY, at: { line: lineIndex, unit: 0 }, kind: "section" });
                  }}>
                  {normalizeSongPart(line.part)}
                  {line.singer && <> - {colors.headingVoices?.length
                    ? <SectionSingerHeading voices={colors.headingVoices} /> : line.singer}</>}
                </button>
              </div>;
              const dragLine = drag && ("line" in drag ? drag.line : drag.at.line);
              if (windowRows && !nearRows.has(lineIndex) && cursor.line !== lineIndex &&
                focusLine !== lineIndex && sectionEdit?.line !== lineIndex && inline?.line !== lineIndex &&
                menu?.at.line !== lineIndex && dragLine !== lineIndex) {
                return (
                  <Fragment key={lineIndex}>
                    {sectionHeader}
                    <div data-line={lineIndex} className={`ttml-line-slot${dropClass(`line:${lineIndex}`)}`}
                      onDragOver={event => { if (drag?.kind === "heading") overHeadingRow(event, lineIndex); }}
                      onDrop={event => {
                        if (drag?.kind === "heading") landHeading(event, drag.line, lineIndex + Number(!firstHalf(event, true)));
                      }}
                      style={{ height: rowHeights.current.get(lineIndex) ?? ESTIMATED_ROW_HEIGHT }} />
                  </Fragment>
                );
              }
              const span = rowTiming.spans[lineIndex];
              const readings = rowTiming.readings[lineIndex];
              const voices = sectionSingers[lineIndex];
              const voice = voices.length ? Math.max(0, voices.indexOf(line.sungBy ?? "")) : -1;
              const wordColor = (singer?: string) => voiceColorStyle(wordRgb(lineIndex, singer));
              const hasSplitReadings = !textLocked && !syncRoman && readings.some(({ parts }) => parts.length > 1);
              const previewReadings = displayedReadings?.[lineIndex];
              const direction = lineDirection(line);
              const adder = (
                <input
                  dir="auto" className="ttml-chip-add"
                  aria-label={`Add words to line ${lineIndex + 1}`}
                  placeholder="Type word here"
                  spellCheck={false}
                  onFocus={() =>
                    setCursor((at) =>
                      at.line === lineIndex ? at : { line: lineIndex, unit: 0 },
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "Escape") event.currentTarget.blur();
                    const box = event.currentTarget;
                    if (
                      !box.value &&
                      event.key === "Backspace" &&
                      !line.units.length &&
                      lines.length > 1
                    ) {
                      event.preventDefault();
                      const next = removeLine(lines, lineIndex);
                      setStructure(next);
                      setCursor(
                        clampCursor(next, {
                          line: Math.max(0, lineIndex - 1),
                          unit: 0,
                        }),
                      );
                      return;
                    }
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    event.stopPropagation();
                    const next = appendWords(
                      lines,
                      lineIndex,
                      event.currentTarget.value,
                    );
                    event.currentTarget.value = "";
                    textRedoField.current = undefined;
                    if (next !== lines) setStructure(next);
                  }}
                />
              );
              const selectLine = <button type="button" className="ttml-line-select"
                aria-label={`Select line ${lineIndex + 1}`} aria-pressed={picked.has(lineIndex)}
                title={`Select line. Shift-click to select a range. ${MODIFIER}-click to add or remove it.`}
                draggable={!textLocked} onDragStart={event => dragLines(event, lineIndex)}
                onMouseDown={event => {
                  if (event.shiftKey || event.ctrlKey || event.metaKey) event.preventDefault();
                }}
                onClick={event => pickLine(event, lineIndex)} />;
              return (
                <Fragment key={lineIndex}>
                {sectionHeader}
                <div
                  data-line={lineIndex}
                  data-line-sync={(showSync && lineSync && !hasWordTiming(line)) || undefined}
                  dir={direction}
                  tabIndex={-1}
                  onContextMenu={(event) => openLineMenu(event, lineIndex)}
                  className={`ttml-card ttml-line${VOICE_CLASS[voice] ?? ""}${line.background ? " background" : ""}${line.opposite ? " opposite" : ""}${cursor.line === lineIndex ? " current" : ""}${line.units.length ? "" : " empty"}${playingLine === lineIndex || liveWords.singing.has(lineIndex) ? " playing" : ""}${picked.has(lineIndex) ? " picked" : ""}${drag?.kind === "line" && drag.selected.has(lineIndex) ? " dragging" : ""}${dropClass(`line:${lineIndex}`)}`}
                  onPointerDown={(event) => {
                    event.currentTarget.draggable = !textLocked && !(
                      event.target as Element
                    ).closest(`button, ${shortcutFields}`);
                  }}
                  onDragStart={(event) =>
                    event.target === event.currentTarget &&
                    dragLines(event, lineIndex)
                  }
                  onDragOver={(event) => {
                    if (drag?.kind === "heading") overHeadingRow(event, lineIndex);
                    else if (drag?.kind === "line") {
                      const before = firstHalf(event, true);
                      const aboveHeading = before && line.part && !canJoinSection(drag, lineIndex);
                      over(event, `${aboveHeading ? "section" : "line"}:${lineIndex}:${before ? "before" : "after"}`);
                    } else if (drag?.kind === "word")
                      over(event, `line:${lineIndex}:end`);
                  }}
                  onDrop={(event) => {
                    if (drag?.kind === "heading") {
                      landHeading(event, drag.line, lineIndex + Number(!firstHalf(event, true)));
                    } else if (drag?.kind === "line") {
                      const before = firstHalf(event, true);
                      landLines(event, drag, before ? lineIndex : lineIndex + 1, before && canJoinSection(drag, lineIndex));
                    } else if (drag?.kind === "word")
                      land(
                        event,
                        moveDragged(drag, {
                          line: lineIndex,
                          unit: line.units.length,
                        }),
                      );
                  }}
                >
                  <span className="ttml-card-number" title={textLocked ? undefined : `${playingLine === lineIndex ? "Playback line. " : ""}Drag to move lines.`}
                    draggable={!textLocked} onDragStart={(event) => dragLines(event, lineIndex)}>
                    {playingLine === lineIndex && <Play size={10} fill="currentColor" aria-label="Playback line" />}
                    {lineIndex + 1}
                  </span>
                  {writing ? (
                    <div className="ttml-card-body">
                      <div className="ttml-chips">
                        {renderUnits(line, (unit, unitIndex) => {
                          const at = { line: lineIndex, unit: unitIndex };
                          const previewReading = previewReadings?.[unitIndex];
                          const editing = !textLocked &&
                            inline?.line === lineIndex &&
                            inline.unit === unitIndex;
                          const chosen =
                            (cursor.line === lineIndex &&
                              cursor.unit === unitIndex &&
                              !spaces.length) ||
                            inGroup(at);
                          return (
                            <Fragment key={unitIndex}>
                              {unitIndex > 0 && !unit.joined && (
                                <button
                                  className={`ttml-space${isSpace(at) ? " chosen" : ""}${dropClass(`gap:${lineIndex}:${unitIndex}`)}`}
                                  draggable={!textLocked}
                                  onClick={(event) => pickSpace(event, at)}
                                  onDragStart={(event) => {
                                    // A picked space drags the picked words with it.
                                    const words = pickedWords();
                                    if (isSpace(at) && words.length)
                                      startDrag(event, {
                                        kind: "word",
                                        at: words[0],
                                        ...(words.length > 1 && {
                                          group: words,
                                        }),
                                      });
                                    else
                                      startDrag(event, { kind: "space", at });
                                  }}
                                  onDragOver={(event) =>
                                    drag?.kind === "word" &&
                                    over(
                                      event,
                                      `gap:${lineIndex}:${unitIndex}:word`,
                                    )
                                  }
                                  onDrop={(event) =>
                                    drag?.kind === "word" &&
                                    land(event, moveDragged(drag, at))
                                  }
                                >
                                  Space
                                </button>
                              )}
                              <span
                                className={
                                  wordRoman
                                    ? "ttml-chip-stack"
                                    : "ttml-chip-plain"
                                }
                                style={wordColor(unit.sungBy)}
                              >
                                {editing ? (
                                  <input
                                    dir="auto" className="ttml-chip-edit"
                                    aria-label={`Edit ${unit.text}`}
                                    autoFocus
                                    defaultValue={unit.text}
                                    spellCheck={false}
                                    onFocus={focusInlineWord}
                                    onBlur={(event) => {
                                      const value = event.currentTarget.value;
                                      setInline(null);
                                      if (value !== unit.text)
                                        commitWord(at, value);
                                    }}
                                    onKeyDown={(event) => {
                                      event.stopPropagation();
                                      if (event.key === "Escape") {
                                        event.preventDefault();
                                        event.currentTarget.value = unit.text;
                                        event.currentTarget.blur();
                                      } else if (event.key === "Enter") {
                                        event.preventDefault();
                                        event.currentTarget.blur();
                                      }
                                    }}
                                  />
                                ) : (
                                  <button
                                    className={`ttml-chip${unit.joined ? " joined" : ""}${chosen ? " chosen" : ""}${drag?.kind === "word" && ((drag.at.line === lineIndex && drag.at.unit === unitIndex) || (drag.group && inGroup(at))) ? " dragging" : ""}${dropClass(`unit:${lineIndex}:${unitIndex}`)}`}
                                    title={
                                      textLocked ? unit.text : unit.joined
                                        ? "Syllable. Double-click to edit; right-click to make it its own word."
                                        : "Double-click to edit; drag to move"
                                    }
                                    draggable={!textLocked}
                                    onDragStart={(event) =>
                                      dragWords(event, at)
                                    }
                                    onDragOver={(event) => {
                                      if (drag?.kind === "word")
                                        over(
                                          event,
                                          `unit:${lineIndex}:${unitIndex}:${firstHalf(event, false) ? "before" : "after"}`,
                                        );
                                      else if (
                                        drag?.kind === "space" &&
                                        unit.joined &&
                                        drag.at.line === lineIndex
                                      )
                                        over(
                                          event,
                                          `unit:${lineIndex}:${unitIndex}:space`,
                                        );
                                    }}
                                    onDrop={(event) => {
                                      if (drag?.kind === "word") {
                                        const word = wordBounds(
                                          line.units,
                                          unitIndex,
                                        );
                                        land(
                                          event,
                                          moveDragged(drag, {
                                            line: lineIndex,
                                            unit: firstHalf(event, false)
                                              ? word.start
                                              : word.end,
                                          }),
                                        );
                                      } else if (
                                        drag?.kind === "space" &&
                                        unit.joined
                                      )
                                        land(
                                          event,
                                          moveSpace(lines, drag.at, at),
                                        );
                                    }}
                                    onClick={(event) => {
                                      event.currentTarget.focus({ preventScroll: true });
                                      if (clickWord(event, at)) return;
                                      setCursor(at);
                                    }}
                                    onDoubleClick={(event) => {
                                      if (mergeSelectedWords(event, at) || textLocked) return;
                                      setCursor(at);
                                      setInline({ ...at, caretAtEnd: true });
                                    }}
                                    onContextMenu={(event) =>
                                      openMenu(event, at)
                                    }
                                  >
                                    <bdi>{romanizationMode === "replace" && previewReading ? previewReading : unit.text}</bdi>
                                    {romanizationMode === "inline" && previewReading && <small className="ttml-romanization-text" dir="auto">{previewReading}</small>}
                                  </button>
                                )}
                                {wordRoman && !textLocked && (
                                  <input
                                    dir="auto" className="ttml-roman"
                                    key={unit.roman ?? ""}
                                    aria-label={`Romanization of ${unit.text}`}
                                    defaultValue={unit.roman ?? ""}
                                    placeholder="–"
                                    spellCheck={false}
                                    onBlur={(event) =>
                                      event.target.value !==
                                        (unit.roman ?? "") &&
                                      setLines(
                                        setUnitRoman(
                                          lines,
                                          at,
                                          event.target.value,
                                        ),
                                      )
                                    }
                                    onKeyDown={(event) =>
                                      event.key === "Enter" &&
                                      event.currentTarget.blur()
                                    }
                                  />
                                )}
                              </span>
                            </Fragment>
                          );
                        })}
                        {line.spaceAfter && (
                          <button
                            className={`ttml-space${isSpace({ line: lineIndex, unit: line.units.length }) ? " chosen" : ""}`}
                            onClick={(event) =>
                              pickSpace(event, {
                                line: lineIndex,
                                unit: line.units.length,
                              })
                            }
                          >
                            Space
                          </button>
                        )}
                        {adder}
                        {selectLine}
                      </div>
                      {!textLocked && (["translation", "romanization"] as const).map((key) => (
                        <label key={key} className="ttml-card-extra">
                          {key === "translation"
                            ? "Translation:"
                            : "Romanization:"}
                          <input
                            key={line[key] ?? ""}
                            dir="auto" defaultValue={line[key] ?? ""}
                            aria-label={`${key === "translation" ? "Translation" : "Romanization"} of line ${lineIndex + 1}`}
                            placeholder="None"
                            spellCheck={false}
                            onBlur={(event) =>
                              event.target.value.trim() !== (line[key] ?? "") &&
                              setLines(
                                setLineText(
                                  lines,
                                  lineIndex,
                                  key,
                                  event.target.value.trim(),
                                ),
                              )
                            }
                            onKeyDown={(event) =>
                              event.key === "Enter" &&
                              event.currentTarget.blur()
                            }
                          />
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="ttml-cells" style={lineSync && !line.background ? wordColor() : undefined}>
                      {renderUnits(line, (unit, unitIndex) => {
                        const at = { line: lineIndex, unit: unitIndex };
                        const previewReading = previewReadings?.[unitIndex];
                        const color = wordColor(unit.sungBy);
                        const selected =
                          cursor.line === lineIndex &&
                          cursor.unit === unitIndex;
                        const editingReading = syncRoman && !!unit.roman;
                        const inputText = editingReading ? unit.roman! : unit.text;
                        const { parts, timings } = readings[unitIndex];
                        const reading = parts.length > 1 ? <span dir="auto" className={`ttml-reading-pieces${syncRoman || romanizationMode === "replace" ? " large" : ""}`}>
                          {parts.map((part, index) => {
                            const span = timings[index];
                            const active = (!!span && position >= span.start && position < span.end) ||
                              (selected && (cursor.part ?? 0) === index);
                            return <span key={index} className={active ? "active" : undefined} onClick={(event) => {
                              event.stopPropagation();
                              if (clickWord(event, at)) return;
                              selectTimingWord({ ...at, part: index });
                            }}>{part}</span>;
                          })}
                        </span> : undefined;
                        const live =
                          (liveWord?.line === lineIndex &&
                            liveWord.unit === unitIndex) ||
                          // The lit word's own line keeps its steadied pick.
                          (liveWord?.line !== lineIndex &&
                            liveWords.live.has(`${lineIndex}:${unitIndex}`));
                        if (
                          !textLocked && inline?.line === lineIndex &&
                          inline.unit === unitIndex
                        )
                          return (
                            <div
                              key={unitIndex}
                              className={`ttml-unit selected editing${unit.joined ? " joined" : ""}${timed(unit) ? " timed" : ""}`}
                              style={color}
                            >
                              <TimePill ms={unit.start} />
                              <input
                                dir="auto" className="ttml-inline-word"
                                aria-label={editingReading ? `Edit the reading of ${unit.text}` : `Edit ${unit.text}`}
                                defaultValue={inputText}
                                spellCheck={false}
                                autoFocus
                                onFocus={focusInlineWord}
                                onBlur={(event) => {
                                  const raw = event.currentTarget.value;
                                  const value = editingReading ? raw.trim() : raw;
                                  setInline(null);
                                  if (value === inputText) return;
                                  if (editingReading) setLines(setUnitRoman(lines, at, value));
                                  else commitWord(at, value);
                                }}
                                onKeyDown={(event) => {
                                  event.stopPropagation();
                                  if (event.key === "Escape") {
                                    event.preventDefault();
                                    event.currentTarget.value = inputText;
                                    event.currentTarget.blur();
                                  } else if (event.key === "Enter") {
                                    event.preventDefault();
                                    event.currentTarget.blur();
                                  }
                                }}
                              />
                              <TimePill ms={unit.end} end />
                            </div>
                          );
                        return (
                          <button
                            key={unitIndex}
                            className={`ttml-unit${unit.joined ? " joined" : ""}${timed(unit) ? " timed" : unit.start !== undefined ? " started" : ""}${selected ? " selected" : ""}${live ? " live" : ""}${inGroup(at) ? " chosen" : ""}${drag?.kind === "word" && ((drag.at.line === lineIndex && drag.at.unit === unitIndex) || (drag.group && inGroup(at))) ? " dragging" : ""}${dropClass(`unit:${lineIndex}:${unitIndex}`)}`}
                            style={color}
                            aria-label={unit.text}
                            aria-current={selected || undefined}
                            title={`Double-click to edit${replayOnDoubleClick ? ", or to replay while playing" : ""}, right-click for word options, ${IS_MAC ? "Cmd+E" : "F2"} to edit, drag to move`}
                            draggable={!textLocked}
                            onDragStart={(event) => dragWords(event, at)}
                            onDragOver={(event) =>
                              drag?.kind === "word" &&
                              over(
                                event,
                                `unit:${lineIndex}:${unitIndex}:${firstHalf(event, false) ? "before" : "after"}`,
                              )
                            }
                            onDrop={(event) => {
                              if (drag?.kind !== "word") return;
                              land(
                                event,
                                moveDragged(drag, {
                                  line: lineIndex,
                                  unit: firstHalf(event, false)
                                    ? unitIndex
                                    : unitIndex + 1,
                                }),
                              );
                            }}
                            onClick={(event) => {
                              event.currentTarget.focus({ preventScroll: true });
                              if (lineIndex !== cursor.line)
                                clickedLine.current = lineIndex;
                              if (clickWord(event, at)) return;
                              selectTimingWord(at);
                            }}
                            onDoubleClick={(event) => {
                              if (mergeSelectedWords(event, at)) return;
                              if (!isPlaying || !replayOnDoubleClick) {
                                if (textLocked) return;
                                setCursor(at);
                                setInline({ ...at, caretAtEnd: true });
                                return;
                              }
                              const start = lineSync ? span?.start : unit.start;
                              if (start === undefined) return;
                              seek(start - 1000);
                              holdLine.current = { line: lineIndex, revision: seekRevision(), uri: track.uri };
                            }}
                            onContextMenu={(event) => openMenu(event, at)}
                          >
                            <TimePill ms={unit.start} />
                            <span
                              dir="auto"
                              className={`ttml-word${WORD_VOICE_CLASS[unit.sungBy ? voices.indexOf(unit.sungBy) : -1] ?? ""}${color ? " voiced" : ""}`}
                              title={
                                (syncRoman && unit.roman) || (romanizationMode === "replace" && previewReading) ? unit.text : undefined
                              }
                            >
                              {syncRoman || romanizationMode === "replace" ? reading ?? (previewReading || parts[0] || unit.text) : unit.text}
                            </span>
                            {romanizationMode === "inline" && previewReading && (reading ?? <small className="ttml-romanization-text" dir="auto">{previewReading}</small>)}
                            {hasSplitReadings && (reading ?? <span className="ttml-reading-pieces" aria-hidden="true" />)}
                            <TimePill ms={unit.end} end />
                          </button>
                        );
                      })}
                      {adder}
                      {selectLine}
                    </div>
                  )}
                  {!writing && (
                    <div className="ttml-line-side">
                      <TimePill ms={span?.start} />
                      <TimePill
                        ms={
                          lineTimingOnly(line) || line.units.some((unit) => unit.end !== undefined)
                            ? span?.end
                            : undefined
                        }
                        end
                      />
                    </div>
                  )}
                  <div className="ttml-line-tools">
                    <button
                      className={line.background ? "active" : ""}
                      aria-pressed={line.background}
                      title="Background vocal"
                      onClick={() => flagLine(lineIndex, "background")}
                    >
                      Background
                    </button>
                    <button
                      className={line.opposite ? "active" : ""}
                      aria-pressed={line.opposite}
                      title="Duet"
                      onClick={() => flagLine(lineIndex, "opposite")}
                    >
                      Duet
                    </button>
                    <button
                      title="Delete line"
                      aria-label="Delete line"
                      disabled={textLocked}
                      onClick={() => {
                        const next = removeLine(lines, lineIndex);
                        setLines(next);
                        setCursor((at) => clampCursor(next, at));
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                    <button
                      title="Add line below"
                      aria-label="Add line below"
                      onClick={() => addBlankLine(lineIndex)}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
                </Fragment>
              );
            })}
          </div>
          {issues.length > 0 && (
            <p className="ttml-issues">{issues.join(" ")}</p>
          )}
        </>
      )}
      {menu && (
        <WordMenu
          key={`${menu.kind}:${menu.at.line}:${menu.at.unit}:${menu.x}:${menu.y}`}
          x={menu.x}
          y={menu.y}
          groups={menu.kind === "section" ? [[
            { icon: TextSelect, label: "Select section", run: () => selectSection(menu.at.line) },
            ...moveToPlayhead(menu.at.line),
            ...(!textLocked ? [
              { icon: Pencil, label: "Edit section", run: () => editSection(menu.at.line) },
              { icon: Eraser, label: "Remove section", run: () => setLines(setSection(lines, menu.at.line)) },
            ] : []),
          ]] : menu.kind === "line" ? lineMenuGroups(menu.at.line) : menuGroups(menu.at)}
          label={menu.kind === "section" ? "Section actions" : menu.kind === "line" ? "Line actions" : "Word actions"}
          onClose={() => setMenu(null)}
        />
      )}
      {formatDialog?.uri === track.uri && formatDialog.lines === lines && <FormatReview
        syncComparison={syncComparison}
        uploadCheck={revisionToResend ? undefined : uploadCheck}
        credit={formatDialog.forSubmit && !revisionToResend && <CreditPreview corrected={!!formatDialog.pass} host={host} track={track} localIsrc={here ? localIsrc : undefined}
          apple={appleOriginal} draft={assist} lines={lines} xml={formatDialog.ttml} format={formatOptions} />}
        key={formatDialog.pass ?? 0}
        songId={activeReview?.songId ?? (state.lyrics_uri === track.uri ? state.lyrics?.lyssna?.songId : undefined)}
        run={liveFormat.run} invalidate={liveFormat.invalidate} artist={track.artists[0]?.name} anchor={formatDialog.anchor}
        onConfirm={formatDialog.forSubmit ? () => void submit() : undefined}
        action={revisionToResend ? "resend" : "submit"}
        ttml={formatDialog.ttml} lines={lines} initial={formatDialog.report} locked={textLocked || textMode}
        coverage={!done ? "untimed" : done < total ? "partial" : "complete"}
        context={formatContext} onChecked={(xml, options, report) => {
          liveFormat.onChecked(xml, options, report);
          applyFormatting(report, options);
        }}
        options={formatOptions ?? {}}
        onOptions={options => setFormatChoice({ uri: track.uri, revision: formatRevision, lines, options })}
        onClose={() => setFormatDialog(undefined)}
        onGo={(line, unit, replacement) => {
          setFormatDialog(undefined);
          clearTimelineSelection();
          setPicked(new Set());
          setTab("write");
          if (replacement) record(["auto_format"]);
          if (replacement) setLines(lines.map((row, i) => replacement.get(i) ?? row));
          setCursor({ line, unit });
          clickedLine.current = undefined;
          scrolledAt.current = Date.now() + 7000;
          window.requestAnimationFrame(() => centre(line, true, true));
        }} />}
      {reviewingGenius && reviewedChanges && <GeniusReview
        changes={{ ...reviewedChanges, differs: reviewedChanges.differs.filter(item => !ignoredGenius.includes(ignoreKey(item))) }}
        onIgnore={(item) => {
          const next = [...ignoredGenius, ignoreKey(item)].slice(-500);
          setIgnoredGenius(next);
          writeStorage(IGNORED_GENIUS, JSON.stringify(next));
        }}
        onGo={(line) => { setCursor({ line, unit: 0 }); centre(line); }}
        onKeep={() => { setGeniusReview(undefined); scrolledAt.current = Date.now(); }}
        canUndo={reviewingGenius.before !== reviewingGenius.applied && lines === reviewingGenius.applied}
        onUndo={() => { undo(); setGeniusReview(undefined); scrolledAt.current = Date.now(); }}
        onMakeLeads={(chosen, background) => setLines(lines.map((line, index) => chosen.includes(index) ? { ...line, background } : line))}
        onFix={(at, genius) => {
          const fixed = fixFromGenius(lines[at], genius);
          if (fixed) record(["genius_lyrics"], reviewingGenius.page);
          if (fixed) setLines(lines.map((line, index) => index === at ? fixed : line));
        }}
        onAddMissing={() => setLines(addMissing(lines, reviewedChanges.missing))}
      />}
      {splittingReading && lines[splittingReading.line]?.units[splittingReading.unit]?.roman && <ReadingSplitDialog
        word={lines[splittingReading.line].units[splittingReading.unit].text}
        reading={lines[splittingReading.line].units[splittingReading.unit].roman!}
        matches={sameReadings(lines, splittingReading)}
        onClose={() => setSplittingReading(null)}
        onConfirm={(reading, everywhere) => {
          const updated = setUnitRoman(lines, splittingReading, reading);
          setLines(everywhere ? splitReadings(updated, reading) : updated);
          setSplittingReading(null);
        }}
      />}
      {translatePrompt && <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(() => setTranslatePrompt(false))}>
        <div role="dialog" aria-modal="true" aria-label="Auto translate" className="ttml-dialog"
          onKeyDown={event => { if (event.key === "Escape") setTranslatePrompt(false); }}>
          <h3>Fill missing English translations?</h3>
          <p>When signed in, Lyssna checks Genius using the song title and artist. Google Translate receives any remaining untranslated lines. Existing translations stay as they are.</p>
          <div className="ttml-dialog-row end">
            <button autoFocus onClick={() => setTranslatePrompt(false)}>Cancel</button>
            <button className="primary" onClick={() => { setTranslatePrompt(false); void autoTranslate(); }}>Translate</button>
          </div>
        </div>
      </div>}
      {sectionEdit && <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(() => setSectionEdit(undefined))}>
        <form className="ttml-dialog ttml-section-edit" aria-label="Edit song section" onClick={(event) => event.stopPropagation()} onSubmit={(event) => {
          event.preventDefault();
          const pending = new FormData(event.currentTarget).get("newSinger");
          const singers = [...sectionEdit.singers, ...voicesOf(String(pending ?? "")).map(name => ({ name }))];
          const colors = new Map(sectionEdit.colors);
          const turnedDown = new Map<string, boolean>();
          for (const box of sectionEdit.singers) {
            const key = voiceKey(box.name);
            const color = boxColor(box, sectionEdit.colors);
            if (color) colors.set(key, color);
            else if (color === null) colors.delete(key);
            if (box.automatic !== undefined) turnedDown.set(key, box.automatic);
          }
          const next = setSectionSinger(setSection(lines, sectionEdit.line, sectionEdit.part), sectionEdit.line, singers);
          setLines(next, undefined, { colors });
          dismissSuggestions(track.uri, turnedDown);
          setSectionEdit(undefined);
        }}>
          <h3>{lines[sectionEdit.line]?.part ? "Edit section" : "Start section here"}</h3>
          <div className="ttml-field">
            <label htmlFor={sectionName}>Section name</label>
            <SuggestionInput id={sectionName} view={window} label="Section name" autoFocus required value={sectionEdit.part}
              options={SECTION_NAMES} optionKey={songPartKey}
              onChange={part => setSectionEdit({ ...sectionEdit, part })} />
          </div>
          <SectionSingers boxes={sectionEdit.singers} lines={lines} sectionIndex={sectionEdit.line} artists={track.artists}
            colors={sectionEdit.colors}
            uri={track.uri} applySuggestions={suggestColors} notify={notify}
            onChange={singers => setSectionEdit({ ...sectionEdit, singers })} />
          <div className="ttml-dialog-row end"><button type="button" onClick={() => setSectionEdit(undefined)}>Cancel</button>
            <button type="submit" className="primary">Save section</button></div>
        </form>
      </div>}
      {splitting && lines[splitting.line]?.units[splitting.unit] && (
        <SplitDialog
          adjust={splitting.adjust}
          units={lines[splitting.line].units}
          index={splitting.unit}
          learned={learned}
          onForget={(key) => {
            const { [key]: _forgotten, ...next } = learned;
            setLearned(next);
            writeStorage(SPLITS_KEY, JSON.stringify(next));
          }}
          onClose={() => setSplitting(null)}
          onConfirm={(choice) => confirmSplit(splitting, choice)}
        />
      )}
      {replacing && lines[replacing.line]?.units[replacing.unit] && (
        <ReplaceDialog
          word={lines[replacing.line].units[replacing.unit].text}
          onClose={() => setReplacing(null)}
          onConfirm={(choice) => confirmReplace(replacing, choice)}
        />
      )}
      {savesDialog}
      {touring && editable && <TtmlTour keys={keys} barSlot={barSlot} onSpectrumPreview={setTourSpectrum} onClose={endTour} />}
      {calibrating && editable && showSync && !touring && <OffsetCalibration
        currentOffset={offset}
        nextKey={keys.next}
        onStart={() => onPlayer({ command: "pause" })}
        onApply={changeOffset}
        onClose={() => setCalibrating(false)}
      />}
      {editingSettings && createPortal(
        <CreatorSettingsDialog
          pins={{ hidden: hiddenShortcuts, change: next => {
            setShowAll(false);
            setHiddenShortcuts(next);
            writeStorage(shortcutKey, next.size ? JSON.stringify([...next]) : null);
          } }}
          renderSettings={renderSettings}
          onTour={() => {
            setEditingSettings(false);
            setTextMode(false);
            setTab("write");
            setTouring(true);
          }}
          classic={classic}
          romanizationMode={romanizationMode}
          onRomanizationMode={changeRomanizationMode}
          romanizationDisabled={textMode || !lines.length}
          onClassic={(on) => {
            setClassic(on);
            setTab("write");
            writeStorage(CLASSIC_KEY, on ? "1" : null);
          }}
          autoDetectBpm={autoDetectBpm}
          automation={automation}
          onAutomation={(key, on) => {
            setAutomation(previous => ({ ...previous, [key]: on }));
            writeStorage(automationKey(key), on ? null : "0");
          }}
          onAutoDetectBpm={(on) => {
            setAutoDetectBpm(on);
            writeStorage(autoDetectBpmKey, on ? null : "0");
          }}
          predictAfterPause={predictAfterPause}
          suggestDuet={suggestDuet}
          primaryShare={primaryShare}
          onPrimaryShare={value => {
            setPrimaryShare(value);
            writeStorage(PRIMARY_SHARE_KEY, value === defaultPrimaryShare ? null : String(value));
          }}
          autoSplit={autoSplit}
          learnedCount={Object.keys(learned).length}
          onForgetSplits={() => {
            writeStorage(SPLITS_KEY, null);
            setLearned({});
          }}
          onAutoSplit={on => {
            setAutoSplit(on);
            writeStorage(AUTO_SPLIT_KEY, on ? null : "0");
          }}
          onSuggestDuet={(on) => {
            setSuggestDuet(on);
            writeStorage(SUGGEST_DUET_KEY, on ? null : "0");
          }}
          onPredictAfterPause={(on) => {
            setPredictAfterPause(on);
            writeStorage(PREDICT_AFTER_PAUSE_KEY, on ? "1" : null);
          }}
          replayOnDoubleClick={replayOnDoubleClick}
          onReplayOnDoubleClick={(on) => {
            setReplayOnDoubleClick(on);
            writeStorage(REPLAY_ON_DOUBLE_CLICK_KEY, on ? null : "0");
          }}
          timingAssistance={timingAssistance}
          onTimingAssistance={changeTimingAssistance}
          showFixSplits={showFixSplits}
          onShowFixSplits={on => {
            setShowFixSplits(on);
            writeStorage(SHOW_FIX_SPLITS_KEY, on ? "1" : null);
          }}
          keys={keys}
          onChange={changeKeys}
          onClose={() => setEditingSettings(false)}
        />, portal
      )}
      {editingMeta && (
        <MetadataDialog
          entries={entries}
          onChange={changeMetadata}
          onReset={() => setMetadata(undefined)}
          onClose={() => setEditingMeta(false)}
        />
      )}
      {barSlot && (spectrumOpen ? (
        <TtmlSpectrogram
          showShortcut={showShortcut}
          key={track.uri}
          id={spectrogramId}
          uri={track.uri}
          duration={track.duration_ms}
          offset={heard}
          beat={beat}
          onBeat={changeBeat}
          divide={beatDivision}
          onDivide={changeBeatDivision}
          timingAssistance={timingAssistance}
          playing={isPlaying}
          lines={lines}
          wordRgb={wordRgb}
          romanizationMode={textLocked ? romanizationMode : "off"}
          displayedReadings={displayedReadings}
          cursor={cursor}
          picked={picked}
          selectedWords={group}
          onSeek={seek}
          onTimelineSelect={clearTimelineSelection}
          onLines={setLines}
          onCursor={setCursor}
          onPickWord={clickWord}
          onMergeWords={mergeSelectedWords}
          onPlayFrom={playFrom}
          onWordContextMenu={(event, at) => {
            if (selectedWordGaps(at).length) openMenu(event, at);
            else playUnit(at);
          }}
          transport={playbar?.transport}
          canCapture={here}
        />
      ) : <CreatorAudioFooter showShortcut={showShortcut} uri={here && track.duration_ms > 0 ? track.uri : undefined} canLoadAudio={here} transport={playbar?.transport} />)}
      {barSlot && createPortal(
        <TtmlBar playing={isPlaying} duration={track.duration_ms}
          peaks={waveformPeaks} spans={barSpans} onSeek={seekTimeline}
          track={playing?.uri === track.uri ? playing : track} recording={here ? recording : undefined}
          speedControl={speedControl} />, barSlot)}
      {playbar?.play && here && state.speedEnabled && createPortal(
        <CreatorPlay playing={isPlaying} onToggle={onToggle} />, playbar.play)}
      {barSlot && createPortal(
        <CreatorSpectrogramToggle open={spectrumOpen} id={spectrogramId}
          onToggle={() => showSpectrogram(!spectrumOpen)} />, playbar?.spectrogram ?? barSlot)}
    </section>
  );
}
