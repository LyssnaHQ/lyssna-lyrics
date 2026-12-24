const storedShortcutGroups = [
  ["Spectrogram", [
    ["audio", "Load audio"], ["share", "Share Spotify audio"],
    ["zoomOut", "Zoom out"], ["zoomIn", "Zoom in"], ["everyLine", "Show every line"],
    ["follow", "Follow playback"], ["center", "Center playhead"], ["voice", "Voice view"],
    ["logPitch", "Log pitch"], ["logVolume", "Log volume"], ["beat", "Tempo and beat grid"], ["colors", "Colors"],
  ]],
  ["Files", [
    ["saves", "Saves"], ["metadata", "Metadata"], ["copy", "Copy TTML"],
    ["genius", "Genius"], ["formatCheck", "Check formatting (beta)"], ["import", "Import lyrics"], ["export", "Export lyrics"],
  ]],
  ["Timing", [
    ["romanization", "Romanization display"], ["wordRoman", "Word romanization (classic tabs)"],
    ["calibrate", "Calibrate offset"], ["readings", "Time readings"], ["undo", "Undo"], ["redo", "Redo"],
    ["clearTiming", "Clear timings"], ["source", "Restore source lyrics"],
  ]],
  ["Editing", [
    ["preview", "Show preview"], ["brackets", "Brackets to background"], ["clearDraft", "Clear draft"],
    ["seed", "Start from current lyrics"], ["text", "Edit as text"], ["romanize", "Auto romanize"], ["translate", "Auto translate"],
    ["split", "Split all syllables"], ["japanese", "Split Japanese per symbol"],
  ]],
] as const;

export type Shortcut = typeof storedShortcutGroups[number][1][number][0];
// Keep saved pin preferences while tap calibration is unavailable.
export const shortcutAvailable = (id: Shortcut) => id !== "calibrate";
export const shortcutGroups = storedShortcutGroups.map(([title, group]) =>
  [title, group.filter(([id]) => shortcutAvailable(id))] as const);

export type ShortcutPins = {
  hidden: ReadonlySet<Shortcut>;
  change: (hidden: Set<Shortcut>) => void;
};
export const shortcutKey = "lyssna.ttml-unpinned-shortcuts";
export const shortcutBadge = (id: Shortcut) => "creator-pin-" + id;
export function readHiddenShortcuts(saved: string | null) {
  const hidden = new Set<Shortcut>();
  try {
    const ids: unknown = JSON.parse(saved ?? "[]");
    if (Array.isArray(ids)) {
      for (const [, group] of storedShortcutGroups) for (const [id] of group) if (ids.includes(id)) hidden.add(id);
    }
  } catch { /* Fall back to the complete toolbar. */ }
  return hidden;
}
