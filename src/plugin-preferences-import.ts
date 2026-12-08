import { storage } from "./enhancements/compat";
import { enhancementPreferences, hasLegacyLoader, initializeEnhancementPreferences, saveEnhancementPreferences } from "./enhancements/config";
import { isRecord, standalonePreferences, type SettingsRecord } from "./lyssna/transfer-format";
import { hasSavedSettings, legacyPreferencesMigrated, readSettings, restoreDesktopAnimatorDefault, saveSettings } from "./settings";
import { validatePreferences } from "./settings-transfer";
import { spicetify, spotikit } from "./host";

const spicyName = /spicy[\W_]*lyrics/i;
function standaloneSpicyInstalled() {
  const globals = window as Window & { _spicy_lyrics?: unknown; SpicyLyrics?: unknown };
  if (globals._spicy_lyrics || globals.SpicyLyrics) return true;
  if (Array.from(document.scripts).some((script) => spicyName.test(script.src))) return true;
  const extensions = spicetify()?.Config?.extensions ?? spotikit()?.Config?.extensions;
  if (typeof extensions === "string") return spicyName.test(extensions);
  return Array.isArray(extensions) && extensions.some((entry: unknown) => {
    if (typeof entry === "string") return spicyName.test(entry);
    if (!entry || typeof entry !== "object") return false;
    const addon = entry as { name?: string; id?: string; path?: string; enabled?: boolean };
    return addon.enabled !== false && [addon.name, addon.id, addon.path].some((value) => value && spicyName.test(value));
  });
}

// Compatible settings to import from Spicy Lyrics.
const sharedSettings = [
  "animationFpsCap", "animationFpsCapEnabled", "creditsFollowLastLine", "disableNpvLyrics", "duetLinePadding",
  "experiment:canvasImmersive", "experiment:keepOverlappingLines", "experiment:lyricsSkeleton", "experiment:newProgressBarStyling",
  "hideNpvLyricsWhenUnavailable", "lineHoverBackground", "lyricsSize", "minimalLyricsMode", "playbackOffset",
  "releaseYearPosition", "removeSpotifyLyricsButton", "rendererVisualStyle", "romanizationDisplay", "scrollLeadEnabled",
  "scrollLeadMs", "seekFadeCompensation", "showNoLyricsNotice", "showNpvDynamicBg", "showScrollToActive", "smoothScrolling", "viewControlsPosition",
];

function select(record: SettingsRecord | undefined, keys: string[]) {
  return Object.fromEntries(keys.filter((key) => record && Object.hasOwn(record, key)).map((key) => [key, record?.[key]]));
}

function sourceList(value: unknown) {
  try {
    const items: unknown = typeof value === "string" ? JSON.parse(value) : value;
    if (Array.isArray(items) && items.every((item) => typeof item === "string")) return items;
  } catch { /* Skip an invalid list while importing other preferences. */ }
}

function convert(settings: SettingsRecord, uiState: SettingsRecord, offsets: SettingsRecord | undefined) {
  const order = sourceList(settings.lyricsSourceOrder);
  const input = standalonePreferences({
    format: "lyssna-settings", version: 1, source: "plugin", exportedAt: "", lyrics: [],
    plugin: {
      settings: {
        ...settings,
        showScrollToActiveButton: settings.showScrollToActiveButton ?? settings.showScrollToActive,
        lyricsSourceOrder: order && ["local", ...order],
        disabledLyricsSources: sourceList(settings.disabledLyricsSources),
      },
      uiState: { ...uiState, forceCompactMode: uiState.forceCompactMode ?? uiState.ForceCompactMode },
      songOffsets: (offsets ?? {}) as Record<string, number>, enhancements: {}, playlistFolders: [],
    },
  });
  input.cinema_lyrics = settings.popupLyricsAllowed;
  input.cinema_window = settings.externalCinemaLyricsAllowed;
  if (!offsets) delete input.lyric_song_offsets;
  return validatePreferences(input);
}

function read(key: string): SettingsRecord | undefined {
  try {
    const value: unknown = JSON.parse(storage.get(key) ?? "null");
    if (isRecord(value)) return value;
  } catch { /* An unreadable record does not block the others. */ }
}

function fromLegacy() {
  const settings = read("LL:settings");
  const uiState = read("LL:uiState");
  const enhancements = read("LL:enhancements");
  if (!settings && !uiState && (!enhancements || !hasLegacyLoader())) return;
  const detached = settings?.dontSyncSpicySettings === true;
  const preferences = { ...settings, ...(!detached && select(read("SL:settings"), sharedSettings)) };
  const ui = { ...uiState, ...(!detached && select(read("SL:uiState"), ["romanization", "forceCompactMode", "ForceCompactMode"])) };
  return {
    lyrics: convert(preferences, ui, read("SL:songOffsets")),
    enhancements: enhancementPreferences({ ...enhancements, hideLyricsButton: preferences.removeSpotifyLyricsButton ?? enhancements?.hideLyricsButton }),
  };
}

export function importPluginPreferences() {
  try {
    initializeEnhancementPreferences(read);
    restoreDesktopAnimatorDefault();
    if (legacyPreferencesMigrated()) return;

    const legacy = fromLegacy();
    const patch = legacy?.lyrics ?? (!hasSavedSettings() && standaloneSpicyInstalled()
      ? convert(select(read("SL:settings"), sharedSettings), read("SL:uiState") ?? {}, read("SL:songOffsets"))
      : undefined);
    if (!patch || (!legacy && !Object.keys(patch).length)) return;

    const settings = readSettings();
    if (patch.lyrics_sources_disabled && settings.lyrics_sources_disabled.includes("local") && !patch.lyrics_sources_disabled.includes("local")) {
      patch.lyrics_sources_disabled = [...patch.lyrics_sources_disabled, "local"];
    }
    if (patch.lyrics_animator) {
      const animator = { ...patch.lyrics_animator };
      if (settings.lyrics_animator.preset || animator.preset === "Legacy") delete animator.preset;
      patch.lyrics_animator = { ...settings.lyrics_animator, ...animator };
    }
    if (patch.lyric_song_offsets) {
      patch.lyric_song_offsets = { ...settings.lyric_song_offsets, ...patch.lyric_song_offsets };
    }
    if (legacy) saveEnhancementPreferences(legacy.enhancements);
    saveSettings({ ...settings, ...patch }, !!legacy);
  } catch (error) {
    console.warn("[Lyssna Lyrics] Could not import external preferences:", error);
  }
}
