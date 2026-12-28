import type { CreatorToggle, CreatorToggles } from "./creator-toggles";
import { cancelEvent, listen } from "../listen";
import { Dropdown } from "../dropdown";
import { automationDetails, readAutomationStart, saveAutomationStart, type AutomationStart } from "./automations";
import { automationBadge, automationIds, shortcutBadge, shortcutGroups, type Automation, type Shortcut } from "./preference-ids";
import type { ShortcutPins } from "./creator-shortcuts";
import { IS_MAC, MODIFIER } from "../platform";
import { useCreatorEnvironment } from "./environment";
import { type ReactElement, useEffect, useState } from "react";
import {
  ArrowRightToLine, AudioLines, Brackets, Copy, Crosshair, Download, Eye, FileInput, FlaskConical, Gauge,
  Globe, GraduationCap, Headphones, History, Keyboard, Languages, LayoutTemplate, ListChecks, type LucideIcon,
  MicVocal, Move, Music2, Pin, Redo2, RotateCcw, Settings2, SlidersHorizontal, Tags, Timer, Trash2,
  Type, Undo2, Upload, Wand2, ZoomIn, ZoomOut,
} from "lucide-react";
import { Toggle } from "../lyssna/toggle";
import { languageModes, type LanguageMode } from "../lyssna/language-mode";
import type { CreatorSectionBuilder, CreatorSettingsSection, RenderCreatorSettings } from "../settings-panel";
import { defaultTimingAssistance, timingAssistanceModes, type TimingAssistance } from "./timing-assistance";

import { DEFAULT_KEYS, KEY_ACTIONS, RESERVED, keyLabel, rebind, type KeyAction, type KeyMap } from "./key-actions";

const spectrumSliders = [
  ["softness", "Softness", "Higher values make smaller adjustments toward the detected boundary."],
  ["accuracy", "Accuracy", "Higher values require a clearer change in the audio before snapping."],
] as const;
const timingOptions = Object.entries(timingAssistanceModes);

const shortcutDetails: Record<Shortcut, [icon: LucideIcon, label: string]> = {
  audio: [Headphones, "Load audio"],
  share: [AudioLines, "Share Spotify audio"],
  zoomOut: [ZoomOut, "Zoom out"],
  zoomIn: [ZoomIn, "Zoom in"],
  everyLine: [Eye, "Show every line"],
  follow: [ArrowRightToLine, "Follow playback"],
  center: [Crosshair, "Center playhead"],
  voice: [MicVocal, "Voice view"],
  logPitch: [Music2, "Log pitch"],
  logVolume: [SlidersHorizontal, "Log volume"],
  beat: [Timer, "Tempo and beat grid"],
  colors: [Settings2, "Colors"],
  saves: [History, "Saves"],
  metadata: [Tags, "Metadata"],
  copy: [Copy, "Copy TTML"],
  genius: [Globe, "Genius"],
  formatCheck: [ListChecks, "Check formatting (beta)"],
  import: [Upload, "Import lyrics"],
  export: [Download, "Export lyrics"],
  romanization: [Languages, "Romanization display"],
  wordRoman: [Languages, "Word romanization (classic tabs)"],
  calibrate: [Timer, "Calibrate offset"],
  readings: [Languages, "Time readings"],
  undo: [Undo2, "Undo"],
  redo: [Redo2, "Redo"],
  clearTiming: [RotateCcw, "Clear timings"],
  source: [FileInput, "Restore source lyrics"],
  preview: [Eye, "Show preview"],
  brackets: [Brackets, "Brackets to background"],
  clearDraft: [Trash2, "Clear draft"],
  seed: [Wand2, "Start from current lyrics"],
  text: [Type, "Edit as text"],
  romanize: [Languages, "Auto romanize"],
  translate: [Languages, "Auto translate"],
  split: [Wand2, "Split all syllables"],
  japanese: [Languages, "Split Japanese per symbol"],
};

export const defaultPrimaryShare = 40;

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
const LABELS: Record<KeyAction, string> = {
  start: "Start word",
  next: "End word and start next",
  end: "End word",
  previous: "Previous word",
  following: "Next word",
  lineUp: "Previous line",
  lineDown: "Next line",
  jumpBack: "Jump to previous word",
  jumpForward: "Jump to next word",
  replay: "Replay line",
  slower: "Slower",
  faster: "Faster",
  normalSpeed: "Normal speed",
  clear: "Clear word",
};

// Plain instructions render in italics. Combinations mix keycaps,
// separators and an optional mouse action, all in display order.
type Tip = [label: string, action: string | (string | ReactElement)[]];
const modClick = (what: string) => [MODIFIER, "/", "Shift", <em key="c">+ click {what}</em>];

const FIXED_KEYS: Tip[] = [
  ["Play or pause", ["Space"]],
  ["Move around", ["←", "→", "↑", "↓"]],
  ["Seek 3 seconds", ["Shift", "+", "←", "→"]],
  ["Clear the word's timing", ["Backspace"]],
  ["Save a version now", [MODIFIER, "+", "S"]],
  ["Undo", [MODIFIER, "+", "Z"]],
  ["Redo", IS_MAC ? ["Cmd", "+", "Shift", "+", "Z"] : ["Ctrl", "+", "Y"]],
];

// Typing only goes into the edit bar's fields, so letter keys stay free for
// timing everywhere else.
const editTips = (replayOnDoubleClick: boolean): Tip[] => [
  ["Select a word", "Click"],
  [replayOnDoubleClick ? "Replay from a word while playing" : "Edit a word while playing", "Double-click"],
  ["Split, replace, join or move a word", "Right-click"],
  ["Play only that word", "Right-click spectrogram"],
  ["Edit the selected word", ["F2", "or", MODIFIER, "+", "E"]],
  ["Keep or undo the edit", ["Enter", "or", "Esc"]],
  ["Add a line below", ["Enter"]],
  ["Delete the selected word", IS_MAC ? ["Cmd", "+", "Backspace"] : ["Del"]],
  ["Split a word into syllables", [<em key="t">type</em>, "|"]],
  ["Insert an em dash while typing", [IS_MAC ? "Option" : "Alt", "+", "-"]],
  ["Pick several words", modClick("words")],
  ["Pick several lines", modClick("a line")],
  ["Select all lines", [MODIFIER, "+", "A"]],
  ["Copy selected lines", [MODIFIER, "+", "C"]],
  ["Paste lines below the selection", [MODIFIER, "+", "V"]],
  ["Duplicate selected lines", [MODIFIER, "+", "D"]],
  ["Move words or lines", "Drag"],
];

function keyPart(part: string | ReactElement, index: number) {
  if (typeof part !== "string") return part;
  return part === "+" || part === "or" || part === "/"
    ? <i key={index}>{part}</i>
    : <kbd key={index}>{part}</kbd>;
}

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
    onChange={choice => onChange(choice as LanguageMode)} options={languageModes} />;
}

// A dialog render owns its sections. Searching can request every tab,
// and later searches can reuse the same rows until the props change.
function lazySections(build: CreatorSectionBuilder): CreatorSectionBuilder {
  let cached: CreatorSettingsSection[] | undefined;
  return controls => cached ??= build(controls);
}

export function CreatorSettingsDialog({
  toggles,
  onToggle,
  automation,
  onAutomation,
  renderSettings,
  pins,
  onTour,
  romanizationMode,
  onRomanizationMode,
  romanizationDisabled,
  primaryShare,
  onPrimaryShare,
  learnedCount,
  onForgetSplits,
  timingAssistance,
  onTimingAssistance,
  keys,
  onChange,
  onClose,
}: {
  toggles: CreatorToggles;
  onToggle: (name: CreatorToggle, on: boolean) => void;
  pins: ShortcutPins;
  automation: Record<Automation, boolean>;
  onAutomation: (key: Automation, on: boolean) => void;
  renderSettings: RenderCreatorSettings;
  onTour: () => void;
  romanizationMode: LanguageMode;
  onRomanizationMode: (mode: LanguageMode) => void;
  romanizationDisabled: boolean;
  primaryShare: number;
  onPrimaryShare: (share: number) => void;
  learnedCount: number;
  onForgetSplits: () => void;
  timingAssistance: TimingAssistance;
  onTimingAssistance: (next: TimingAssistance) => void;
  keys: KeyMap;
  onChange: (keys: KeyMap) => void;
  onClose: () => void;
}) {
  const { view: window } = useCreatorEnvironment();
  const toggle = (name: CreatorToggle, label: string) =>
    <Toggle label={label} checked={toggles[name]} onChange={on => onToggle(name, on)} />;
  const [start, setStart] = useState(readAutomationStart);
  const [listening, setListening] = useState<KeyAction | null>(null);
  const [confirmForget, setConfirmForget] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const onKey = (event: KeyboardEvent) => {
      cancelEvent(event);
      const key = event.key.toLowerCase();
      if (key === "escape") return setListening(null);
      if (RESERVED.has(key) || event.ctrlKey || event.altKey || event.metaKey)
        return;
      onChange(rebind(keys, listening, key));
      setListening(null);
    };
    return listen(window, "keydown", onKey, true);
  }, [listening, keys, onChange]);
  const changed = KEY_ACTIONS.some(action => keys[action] !== DEFAULT_KEYS[action]);
  const shortcuts = lazySections(({ SettingRow }) => {
    const pin = <Pin size={13} aria-hidden="true" className="ttml-pin-mark" />;
    return [
      ["Shortcuts", "Quick access", Pin, [
        <SettingRow key="creator-pin-reset" label="Pinned shortcuts"
          help="Choose which buttons stay visible. Use Show all shortcuts beside Settings to reveal the rest. Keyboard bindings stay active.">
          <button type="button" className="pill outline" disabled={!pins.hidden.size} onClick={() => pins.change(new Set())}>Pin all</button>
        </SettingRow>,
      ]],
      ...shortcutGroups.map(([title, group]): CreatorSettingsSection => {
        let shown = 0;
        const rows = group.map(id => {
          const [Icon, label] = shortcutDetails[id];
          const pinned = !pins.hidden.has(id);
          if (pinned) shown++;
          return <SettingRow key={shortcutBadge(id)} label={label} keywords="pin unpin toolbar quick access" tile>
            <button type="button" className="ttml-pin-choice" aria-pressed={pinned}
              title={`${pinned ? "Hide" : "Show"} ${label}`} onClick={() => {
                const next = new Set(pins.hidden);
                if (pinned) next.add(id);
                else next.delete(id);
                pins.change(next);
              }}>
              <Icon size={15} aria-hidden="true" /><span>{label}</span>
              {pin}
            </button>
          </SettingRow>;
        });
        return ["Shortcuts", title, Pin, rows, false, undefined,
          shown === group.length ? "All shown" : `${shown} of ${group.length} shown`];
      }),
    ];
  });
  const settings = lazySections(({ SettingRow, SettingsRange }) => [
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
          onChange={value => { setStart(value as AutomationStart); saveAutomationStart(value as AutomationStart); }}
          options={[["ask", "Ask each time"], ["always", "Run enabled tasks"], ["off", "Disable automated tasks"]]} />
      </SettingRow>,
      ...automationIds.map(key => {
        const [label, help] = automationDetails[key];
        return <SettingRow key={automationBadge(key)} label={label} help={help} keywords="automatic automation">
          <Toggle label={label} checked={automation[key]} onChange={on => onAutomation(key, on)} />
        </SettingRow>;
      }),
      <SettingRow key="creator-suggest-duet" label="Use suggested Duet" keywords="singers Genius Spotify artists"
        help="Switch sides when the lead singer changes. Background vocals follow the lead.">
        {toggle("suggestDuet", "Use suggested Duet")}
      </SettingRow>,
      <SettingRow key="creator-duet-primary-share" label="Minimum lead share for primary artist" keywords="singers Genius Spotify duet threshold"
        help="If the first Spotify artist sings less than this share of named lead lines, the most frequent lead takes the main side. Set to 0% to always favor the first artist.">
        <SettingsRange label="Minimum lead share for primary artist" min={0} max={100} unit="%" value={primaryShare}
          canReset={primaryShare !== defaultPrimaryShare} onChange={onPrimaryShare} onReset={() => onPrimaryShare(defaultPrimaryShare)} />
      </SettingRow>,
      <SettingRow key="creator-auto-split" label="Auto-split new drafts" keywords="syllables automatic segment words"
        help="Separate words that share one timing, then split them into syllables when time allows. Opening a saved draft keeps existing splits.">
        {toggle("autoSplit", "Auto-split new drafts")}
      </SettingRow>,
      <SettingRow key="auto-detect-bpm" label={autoDetectBpmLabel}
        help="Show a beat grid when Creator finds a tempo for the song.">
        {toggle("autoDetectBpm", autoDetectBpmLabel)}
      </SettingRow>,
      <SettingRow key="predictive" label={predictiveWordLabel}
        help="Start word begins up to 50 ms before your tap when there is a gap in the lead or background vocals you are timing.">
        {toggle("predictAfterPause", predictiveWordLabel)}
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
        {toggle("replayOnDoubleClick", replayOnDoubleClickLabel)}
      </SettingRow>,
    ]],
    ["Settings", "Experimental", FlaskConical, [
      <SettingRow key="timing-assistance" label="Timing assistance" keywords="spectrogram assistant beatline snap to grid"
        help={timingAssistance.mode === "spectrum"
          ? "Dragging a word or edge snaps toward nearby changes in imported or recorded audio. Hold Shift to move freely."
          : timingAssistance.mode === "beat"
            ? "Timing keys and dragging snap to the grid set in Tempo. Hold Shift to move freely."
            : "Choose an experimental aid for word timing."}>
        <Dropdown className="settings-select" aria-label="Timing assistance" value={timingAssistance.mode}
          onChange={choice => onTimingAssistance({ ...timingAssistance, mode: choice as TimingAssistance["mode"] })}
          options={timingOptions} />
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
        {toggle("showFixSplits", fixSplitsLabel)}
      </SettingRow>,
    ]],
    ["Settings", "Layout", LayoutTemplate, [
      <SettingRow key="classic" label="Separate Lyrics, Sync and Preview tabs">
        {toggle("classic", "Separate Lyrics, Sync and Preview tabs")}
      </SettingRow>,
    ]],
    ["Settings", "Help", GraduationCap, [
      <SettingRow key="walkthrough" label="Walkthrough" help="Learn how to time words and use the editor.">
        <button type="button" className="pill outline" onClick={onTour}>Start walkthrough</button>
      </SettingRow>,
    ]],
  ]);
  const controls = lazySections(({ SettingRow }) => {
    const keyRows = (title: keyof typeof GROUPS) => GROUPS[title].map((action) => (
      <SettingRow key={action} label={LABELS[action]} keywords={keyLabel(keys[action])}>
        <button type="button" className={`ttml-keycap${listening === action ? " listening" : ""}${keys[action] !== DEFAULT_KEYS[action] ? " custom" : ""}`}
          aria-label={`${LABELS[action]} key`} title="Click, then press a new key. Keys already in use swap actions."
          onClick={() => setListening(listening === action ? null : action)} onBlur={() => setListening(null)}>
          {listening === action ? "Press a key" : keyLabel(keys[action])}
        </button>
      </SettingRow>
    ));
    const comboRows = (rows: Tip[]) =>
      rows.map(([label, combo]) => (
        <SettingRow key={label} label={label}>
          <span className="ttml-settings-combo">
            {typeof combo === "string" ? <em>{combo}</em> : combo.map(keyPart)}
          </span>
        </SettingRow>
      ));
    return [
      ["Controls", "Timing", Timer, keyRows("Timing")],
      ["Controls", "Always", Keyboard, comboRows(FIXED_KEYS)],
      ["Controls", "Moving", Move, keyRows("Moving")],
      ["Controls", "Speed", Gauge, keyRows("Speed")],
      ["Controls", "Editing", Keyboard, comboRows(editTips(toggles.replayOnDoubleClick)), true],
    ];
  });
  const all = lazySections(ui => shortcuts(ui).concat(settings(ui), controls(ui)));
  return renderSettings({ Shortcuts: shortcuts, Settings: settings, Controls: controls, all }, onClose,
    <button type="button" className="pill outline ttml-reset-keys" disabled={!changed} onClick={() => onChange({ ...DEFAULT_KEYS })}
      title="Reset keys" aria-label="Reset keys">
      <RotateCcw size={14} aria-hidden="true" /><span>Reset keys</span>
    </button>,
  );
}
