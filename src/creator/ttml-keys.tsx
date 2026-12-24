import { creatorPreferenceChanged } from "./preference-event";
import { Dropdown } from "../dropdown";
import { automationBadge, creatorAutomations, readAutomationStart, saveAutomationStart, type Automation, type AutomationStart } from "./automations";
import { shortcutBadge, shortcutGroups, type Shortcut, type ShortcutPins } from "./creator-shortcuts";
import { useCreatorEnvironment } from "./environment";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import {
  ArrowRightToLine, AudioLines, Brackets, Copy, Crosshair, Download, Eye, FileInput, FlaskConical, Gauge,
  Globe, GraduationCap, Headphones, History, Keyboard, Languages, LayoutTemplate, ListChecks, type LucideIcon,
  MicVocal, Move, Music2, Pin, Redo2, RotateCcw, Settings2, SlidersHorizontal, Tags, Timer, Trash2,
  Type, Undo2, Upload, Wand2, ZoomIn, ZoomOut,
} from "lucide-react";
import { IS_MAC, MODIFIER } from "./environment";
import { SettingRow, Toggle } from "../lyssna/setting-row";
import { SettingsRange } from "../lyssna/settings-range";
import { languageModes, type LanguageMode } from "../lyssna/language-mode";
import type { CreatorSettingsSection, RenderCreatorSettings } from "../settings-panel";
import { defaultTimingAssistance, timingAssistanceModes, type TimingAssistance } from "./timing-assistance";

import { KEY_ACTIONS } from "./key-actions";
export { KEY_ACTIONS };

const shortcutIcons: Record<Shortcut, LucideIcon> = {
  audio: Headphones, share: AudioLines, zoomOut: ZoomOut, zoomIn: ZoomIn, everyLine: Eye,
  follow: ArrowRightToLine, center: Crosshair, voice: MicVocal, logPitch: Music2,
  logVolume: SlidersHorizontal, beat: Timer, colors: Settings2,
  saves: History, metadata: Tags, copy: Copy, genius: Globe, formatCheck: ListChecks, import: Upload, export: Download,
  romanization: Languages, wordRoman: Languages, calibrate: Timer, readings: Languages,
  undo: Undo2, redo: Redo2, clearTiming: RotateCcw, source: FileInput,
  preview: Eye, brackets: Brackets, clearDraft: Trash2, seed: Wand2, text: Type,
  romanize: Languages, translate: Languages, split: Wand2, japanese: Languages,
};

export type KeyAction = (typeof KEY_ACTIONS)[number][0];
export type KeyMap = Record<KeyAction, string>;

// AMLL TTML Tool's defaults, except replay, which AMLL has no key for.
export const DEFAULT_KEYS: KeyMap = {
  start: "f",
  next: "g",
  end: "h",
  previous: "a",
  following: "d",
  lineUp: "w",
  lineDown: "s",
  jumpBack: "r",
  jumpForward: "y",
  replay: "t",
  slower: "[",
  faster: "]",
  normalSpeed: "'",
  clear: "c",
};
// Arrows, Space, Backspace, Delete and Ctrl shortcuts stay fixed.
const RESERVED = new Set([
  "delete",
  " ",
  "arrowleft",
  "arrowright",
  "arrowup",
  "arrowdown",
  "backspace",
  "escape",
  "tab",
  "enter",
  "shift",
  "control",
  "alt",
  "meta",
]);

export const defaultPrimaryShare = 40;
const KEYS_STORAGE = "lyssna.ttml-keys";

export function loadKeys(): KeyMap {
  try {
    const saved = JSON.parse(localStorage.getItem(KEYS_STORAGE) ?? "{}");
    const keys = { ...DEFAULT_KEYS };
    for (const [action] of KEY_ACTIONS)
      if (
        typeof saved?.[action] === "string" &&
        saved[action] &&
        !RESERVED.has(saved[action])
      )
        keys[action] = saved[action];
    return keys;
  } catch {
    return { ...DEFAULT_KEYS };
  }
}
export function saveKeys(keys: KeyMap) {
  try {
    localStorage.setItem(KEYS_STORAGE, JSON.stringify(keys));
    creatorPreferenceChanged();
  } catch {
    // The bindings still apply until the creator closes.
  }
}

export const actionFor = (keys: KeyMap, key: string) =>
  KEY_ACTIONS.find(([action]) => keys[action] === key)?.[0];

/** Gives `action` the key, swapping with any action that had it. */
export function rebind(keys: KeyMap, action: KeyAction, key: string): KeyMap {
  const holder = actionFor(keys, key);
  const next = { ...keys, [action]: key };
  if (holder && holder !== action) next[holder] = keys[action];
  return next;
}

export const keyLabel = (key: string) =>
  key === "delete" ? "Del" : key.length === 1 ? key.toUpperCase() : key;

const GROUPS: Record<string, KeyAction[]> = {
  Timing: ["start", "next", "end", "clear"],
  Moving: [
    "previous",
    "following",
    "lineUp",
    "lineDown",
    "jumpBack",
    "jumpForward",
    "replay",
  ],
  Speed: ["slower", "faster", "normalSpeed"],
};
const LABELS = Object.fromEntries(KEY_ACTIONS) as Record<KeyAction, string>;

const caps = (...names: string[]) =>
  names.map((name, index) => <kbd key={index}>{name}</kbd>);
const plus = <i key="+">+</i>;

const or = <i key="or">or</i>;
const modClick = (what: string) => [
  ...caps(MODIFIER),
  <i key="/">/</i>,
  ...caps("Shift"),
  <em key="c">+ click {what}</em>,
];

const FIXED_KEYS: [string, ReactNode][] = [
  ["Play or pause", caps("Space")],
  ["Move around", caps("←", "→", "↑", "↓")],
  ["Seek 3 seconds", [...caps("Shift"), plus, ...caps("←", "→")]],
  ["Clear the word's timing", caps("Backspace")],
  ["Save a version now", [...caps(MODIFIER), plus, ...caps("S")]],
  ["Undo", [...caps(MODIFIER), plus, ...caps("Z")]],
  [
    "Redo",
    IS_MAC
      ? [...caps("Cmd"), plus, ...caps("Shift"), plus, ...caps("Z")]
      : [...caps("Ctrl"), plus, ...caps("Y")],
  ],
];

// Typing only goes into the edit bar's fields, so letter keys stay free for
// timing everywhere else.
const editTips = (replayOnDoubleClick: boolean): [string, ReactNode][] => [
  ["Select a word", <em>Click</em>],
  [replayOnDoubleClick ? "Replay from a word while playing" : "Edit a word while playing", <em>Double-click</em>],
  ["Split, replace, join or move a word", <em>Right-click</em>],
  ["Play only that word", <em>Right-click spectrogram</em>],
  [
    "Edit the selected word",
    [...caps("F2"), or, ...caps(MODIFIER), plus, ...caps("E")],
  ],
  ["Keep or undo the edit", [...caps("Enter"), or, ...caps("Esc")]],
  ["Add a line below", caps("Enter")],
  [
    "Delete the selected word",
    IS_MAC ? [...caps("Cmd"), plus, ...caps("Backspace")] : caps("Del"),
  ],
  ["Split a word into syllables", [<em key="t">type</em>, ...caps("|")]],
  ["Insert an em dash while typing", [...caps(IS_MAC ? "Option" : "Alt"), plus, ...caps("-")]],
  ["Pick several words", modClick("words")],
  ["Pick several lines", modClick("a line")],
  ["Select all lines", [...caps(MODIFIER), plus, ...caps("A")]],
  ["Copy selected lines", [...caps(MODIFIER), plus, ...caps("C")]],
  ["Paste lines below the selection", [...caps(MODIFIER), plus, ...caps("V")]],
  ["Duplicate selected lines", [...caps(MODIFIER), plus, ...caps("D")]],
  ["Move words or lines", <em>Drag</em>],
];

const comboRows = (rows: [string, ReactNode][]) =>
  rows.map(([label, combo]) => (
    <SettingRow key={label} label={label}>
      <span className="ttml-settings-combo">
        {Array.isArray(combo)
          ? combo.map((part, index) => <Fragment key={index}>{part}</Fragment>)
          : combo}
      </span>
    </SettingRow>
  ));

const predictiveWordLabel = "Predictive word after pause";
const replayOnDoubleClickLabel = "Double-click to play section";
const autoDetectBpmLabel = "Auto Detect BPM";
export const fixSplitsLabel = "Fix splits";

export function CreatorRomanizationSelect({ mode, onChange, disabled }: {
  mode: LanguageMode;
  onChange: (mode: LanguageMode) => void;
  disabled?: boolean;
}) {
  return <Dropdown className="settings-select" aria-label="Romanization display" value={mode} disabled={disabled}
    onChange={choice => onChange(choice as LanguageMode)}>
    {languageModes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
  </Dropdown>;
}

export function CreatorSettingsDialog({
  automation,
  onAutomation,
  renderSettings,
  pins,
  onTour,
  classic,
  onClassic,
  romanizationMode,
  onRomanizationMode,
  romanizationDisabled,
  autoDetectBpm,
  onAutoDetectBpm,
  predictAfterPause,
  suggestDuet,
  onSuggestDuet,
  primaryShare,
  onPrimaryShare,
  autoSplit,
  onAutoSplit,
  learnedCount,
  onForgetSplits,
  onPredictAfterPause,
  replayOnDoubleClick,
  onReplayOnDoubleClick,
  timingAssistance,
  onTimingAssistance,
  showFixSplits,
  onShowFixSplits,
  keys,
  onChange,
  onClose,
}: {
  pins: ShortcutPins;
  automation: Record<Automation, boolean>;
  onAutomation: (key: Automation, on: boolean) => void;
  renderSettings: RenderCreatorSettings;
  onTour: () => void;
  classic: boolean;
  onClassic: (on: boolean) => void;
  romanizationMode: LanguageMode;
  onRomanizationMode: (mode: LanguageMode) => void;
  romanizationDisabled: boolean;
  autoDetectBpm: boolean;
  onAutoDetectBpm: (on: boolean) => void;
  predictAfterPause: boolean;
  suggestDuet: boolean;
  onSuggestDuet: (on: boolean) => void;
  primaryShare: number;
  onPrimaryShare: (share: number) => void;
  autoSplit: boolean;
  onAutoSplit: (on: boolean) => void;
  learnedCount: number;
  onForgetSplits: () => void;
  onPredictAfterPause: (on: boolean) => void;
  replayOnDoubleClick: boolean;
  onReplayOnDoubleClick: (on: boolean) => void;
  timingAssistance: TimingAssistance;
  onTimingAssistance: (next: TimingAssistance) => void;
  showFixSplits: boolean;
  onShowFixSplits: (on: boolean) => void;
  keys: KeyMap;
  onChange: (keys: KeyMap) => void;
  onClose: () => void;
}) {
  const { view: window } = useCreatorEnvironment();
  const [start, setStart] = useState(readAutomationStart);
  const [listening, setListening] = useState<KeyAction | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const key = event.key.toLowerCase();
      if (key === "escape") return setListening(null);
      if (RESERVED.has(key) || event.ctrlKey || event.altKey || event.metaKey)
        return;
      onChange(rebind(keys, listening, key));
      setListening(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listening, keys, onChange]);
  const changed = KEY_ACTIONS.some(
    ([action]) => keys[action] !== DEFAULT_KEYS[action],
  );
  const keyRows = (title: keyof typeof GROUPS) => GROUPS[title].map((action) => (
    <SettingRow key={action} label={LABELS[action]} keywords={keyLabel(keys[action])}>
      <button type="button" className={`ttml-keycap${listening === action ? " listening" : ""}${keys[action] !== DEFAULT_KEYS[action] ? " custom" : ""}`}
        aria-label={`${LABELS[action]} key`} title="Click, then press a new key. Keys already in use swap actions."
        onClick={() => setListening(listening === action ? null : action)} onBlur={() => setListening(null)}>
        {listening === action ? "Press a key" : keyLabel(keys[action])}
      </button>
    </SettingRow>
  ));
  const spectrumSliders = [
    ["softness", "Softness", "Higher values make smaller adjustments toward the detected boundary."],
    ["accuracy", "Accuracy", "Higher values require a clearer change in the audio before snapping."],
  ] as const;
  const sections: CreatorSettingsSection[] = [
    ["Shortcuts", "Quick access", Pin, [
      <SettingRow key="creator-pin-reset" label="Pinned shortcuts"
        help="Choose which buttons stay visible. Use Show all shortcuts beside Settings to reveal the rest. Keyboard bindings stay active.">
        <button type="button" className="pill outline" disabled={!pins.hidden.size} onClick={() => pins.change(new Set())}>Pin all</button>
      </SettingRow>,
    ]],
    ...shortcutGroups.map(([title, group]): CreatorSettingsSection => {
      const shown = group.filter(([id]) => !pins.hidden.has(id)).length;
      const rows = group.map(([id, label]) => {
        const Icon = shortcutIcons[id];
        const pinned = !pins.hidden.has(id);
        return <SettingRow key={shortcutBadge(id)} label={label} keywords="pin unpin toolbar quick access" tile>
          <button type="button" className="ttml-pin-choice" aria-pressed={pinned}
            title={`${pinned ? "Hide" : "Show"} ${label}`} onClick={() => {
              const next = new Set(pins.hidden);
              if (pinned) next.add(id);
              else next.delete(id);
              pins.change(next);
            }}>
            <Icon size={15} aria-hidden="true" /><span>{label}</span>
            <Pin size={13} aria-hidden="true" className="ttml-pin-mark" />
          </button>
        </SettingRow>;
      });
      return ["Shortcuts", title, Pin, rows, false, undefined,
        shown === group.length ? "All shown" : `${shown} of ${group.length} shown`];
    }),
    ["Settings", "Display", Languages, [
      <SettingRow key="creator-romanization-view" label="Romanization display" keywords="latin reading preview transliteration"
        help="Show readings under the words or in their place. You can merge words and add words or lines. Turn romanization off to edit existing text.">
        <CreatorRomanizationSelect mode={romanizationMode} onChange={onRomanizationMode} disabled={romanizationDisabled} />
      </SettingRow>,
    ]],
    ["Settings", "Automation", Gauge, [
      <SettingRow key="creator-automation-start" label="When Creator opens" keywords="prompt automatic tasks auto fetch"
        help="Applies next time you open Creator. Auto fetch can still run enabled tasks for the current song.">
        <Dropdown className="settings-select" aria-label="When Creator opens" value={start}
          onChange={value => { setStart(value as AutomationStart); saveAutomationStart(value as AutomationStart); }}>
          <option value="ask">Ask each time</option>
          <option value="always">Run enabled tasks</option>
          <option value="off">Disable automated tasks</option>
        </Dropdown>
      </SettingRow>,
      ...creatorAutomations.map(([key, label, help]) => (
        <SettingRow key={automationBadge(key)} label={label} help={help} keywords="automatic automation">
          <Toggle label={label} checked={automation[key]} onChange={on => onAutomation(key, on)} />
        </SettingRow>
      )),
      <SettingRow key="creator-suggest-duet" label="Use suggested Duet" keywords="singers Genius Spotify artists"
        help="Switch sides when the lead singer changes. Background vocals follow the lead.">
        <Toggle label="Use suggested Duet" checked={suggestDuet} onChange={onSuggestDuet} />
      </SettingRow>,
      <SettingRow key="creator-duet-primary-share" label="Minimum lead share for primary artist" keywords="singers Genius Spotify duet threshold"
        help="If the first Spotify artist sings less than this share of named lead lines, the most frequent lead takes the main side. Set to 0% to always favor the first artist.">
        <SettingsRange label="Minimum lead share for primary artist" min={0} max={100} unit="%" value={primaryShare}
          canReset={primaryShare !== defaultPrimaryShare} onChange={onPrimaryShare} onReset={() => onPrimaryShare(defaultPrimaryShare)} />
      </SettingRow>,
      <SettingRow key="creator-auto-split" label="Auto-split new drafts" keywords="syllables automatic segment words"
        help="Separate words that share one timing, then split them into syllables when time allows. Opening a saved draft keeps existing splits.">
        <Toggle label="Auto-split new drafts" checked={autoSplit} onChange={onAutoSplit} />
      </SettingRow>,
      <SettingRow key="auto-detect-bpm" label={autoDetectBpmLabel}
        help="Show a beat grid when Creator finds a tempo for the song.">
        <Toggle label={autoDetectBpmLabel} checked={autoDetectBpm} onChange={onAutoDetectBpm} />
      </SettingRow>,
      <SettingRow key="predictive" label={predictiveWordLabel}
        help="Start word begins up to 50 ms before your tap when there is a gap in the lead or background vocals you are timing.">
        <Toggle label={predictiveWordLabel} checked={predictAfterPause} onChange={onPredictAfterPause} />
      </SettingRow>,
    ], false, "automation"],
    ["Settings", "Timing", Timer, [
      <SettingRow key="creator-forget-splits" label="Remembered splits" keywords="forget all splits clear reset saved syllables dictionary"
        help={confirmForget
          ? `Forget saved splits for all ${learnedCount} words on this device? This cannot be undone. Existing drafts stay unchanged.`
          : `${learnedCount} saved ${learnedCount === 1 ? "word" : "words"} on this device. Forgetting splits restores default suggestions in Creator and playback.`}>
        {confirmForget ? <>
          <button type="button" className="pill outline" onClick={() => setConfirmForget(false)}>Cancel</button>
          <button type="button" className="pill outline" onClick={() => {
            setConfirmForget(false);
            onForgetSplits();
          }}>Confirm</button>
        </> : <button type="button" className="pill outline" disabled={!learnedCount}
          onClick={() => setConfirmForget(true)}>Forget all splits</button>}
      </SettingRow>,
      <SettingRow key="replay-on-double-click" label={replayOnDoubleClickLabel}
        help="While audio is playing, double-click a timed word to replay from one second before it. Turn this off to edit the word while audio keeps playing.">
        <Toggle label={replayOnDoubleClickLabel} checked={replayOnDoubleClick} onChange={onReplayOnDoubleClick} />
      </SettingRow>,
    ]],
    ["Settings", "Experimental", FlaskConical, [
      <SettingRow key="timing-assistance" label="Timing assistance" keywords="spectrogram assistant beatline snap to grid"
        help={timingAssistance.mode === "spectrum"
          ? "Hold Shift while dragging a word or edge to snap toward nearby changes in imported or recorded audio."
          : timingAssistance.mode === "beat"
            ? "Timing keys snap to the grid set in Tempo. Hold Shift while dragging to snap to the grid."
            : "Choose an experimental aid for word timing."}>
        <Dropdown className="settings-select" aria-label="Timing assistance" value={timingAssistance.mode}
          onChange={choice => onTimingAssistance({ ...timingAssistance, mode: choice as TimingAssistance["mode"] })}>
          {Object.entries(timingAssistanceModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Dropdown>
      </SettingRow>,
      ...(timingAssistance.mode === "spectrum" ? spectrumSliders.map(([field, label, help]) => (
        <SettingRow key={field} label={label} help={help}>
          <SettingsRange label={label} min={0} max={100} unit="%" value={timingAssistance[field]}
            canReset={timingAssistance[field] !== defaultTimingAssistance[field]}
            onChange={value => onTimingAssistance({ ...timingAssistance, [field]: value })}
            onReset={() => onTimingAssistance({ ...timingAssistance, [field]: defaultTimingAssistance[field] })} />
        </SettingRow>
      )) : []),
      <SettingRow key="fix-ing-splits" label={fixSplitsLabel}
        help={'Correct existing splits using saved splits and the dictionary. Speech suggestions can move consonants onto vowel-led syllables without changing timing. The fallback for "ing" can shift the last split up to 50 ms earlier.'}>
        <Toggle label={fixSplitsLabel} checked={showFixSplits} onChange={onShowFixSplits} />
      </SettingRow>,
    ]],
    ["Settings", "Layout", LayoutTemplate, [
      <SettingRow key="classic" label="Separate Lyrics, Sync and Preview tabs">
        <Toggle label="Separate Lyrics, Sync and Preview tabs" checked={classic} onChange={onClassic} />
      </SettingRow>,
    ]],
    ["Settings", "Help", GraduationCap, [
      <SettingRow key="walkthrough" label="Walkthrough" help="Learn how to time words and use the editor.">
        <button type="button" className="pill outline" onClick={onTour}>Start walkthrough</button>
      </SettingRow>,
    ]],
    ["Controls", "Timing", Timer, keyRows("Timing")],
    ["Controls", "Always", Keyboard, comboRows(FIXED_KEYS)],
    ["Controls", "Moving", Move, keyRows("Moving")],
    ["Controls", "Speed", Gauge, keyRows("Speed")],
    ["Controls", "Editing", Keyboard, comboRows(editTips(replayOnDoubleClick)), true],
  ];
  return renderSettings(sections, onClose,
    <button type="button" className="pill outline ttml-reset-keys" disabled={!changed} onClick={() => onChange({ ...DEFAULT_KEYS })}
      title="Reset keys" aria-label="Reset keys">
      <RotateCcw size={14} aria-hidden="true" /><span>Reset keys</span>
    </button>,
  );
}
