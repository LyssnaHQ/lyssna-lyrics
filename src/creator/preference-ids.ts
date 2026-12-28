// Cloud sync and settings badges need the IDs on startup. Labels,
// keyboard handling and shortcut icons load when Creator opens.
export const automationIds = ["lyrics", "times", "sections", "singers", "colors", "hyphens", "format", "explicit", "pause"] as const;
export type Automation = typeof automationIds[number];
export const automationBadge = (key: Automation) => "creator-auto-" + key;

export const storedShortcutGroups = [
  ["Spectrogram", ["audio", "share", "zoomOut", "zoomIn", "everyLine", "follow", "center", "voice", "logPitch", "logVolume", "beat", "colors"]],
  ["Files", ["saves", "metadata", "copy", "genius", "formatCheck", "import", "export"]],
  ["Timing", ["romanization", "wordRoman", "calibrate", "readings", "undo", "redo", "clearTiming", "source"]],
  ["Editing", ["preview", "brackets", "clearDraft", "seed", "text", "romanize", "translate", "split", "japanese"]],
] as const;

export type Shortcut = typeof storedShortcutGroups[number][1][number][number];
export const shortcutBadge = (id: Shortcut) => "creator-pin-" + id;
// Keep saved pin preferences while tap calibration is unavailable.
export const shortcutAvailable = (id: Shortcut) => id !== "calibrate";
export const shortcutGroups = storedShortcutGroups.map(([title, group]) =>
  [title, group.filter(shortcutAvailable)] as const);
export const shortcutIds = shortcutGroups.flatMap<Shortcut>(([, group]) => group);

// AMLL TTML Tool's defaults, except replay, which AMLL has no key for.
export const DEFAULT_KEYS = {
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
export type KeyAction = keyof typeof DEFAULT_KEYS;
export const KEY_ACTIONS = Object.keys(DEFAULT_KEYS) as KeyAction[];
