import { isBoolean, isNumber, isString } from "../value-types";
import { exceedsUtf8Limit } from "../utf8-limit";

// Version 1 wire format shared by both Lyssna apps.
export type SettingsRecord = Record<string, unknown>;
export type TransferLyrics = {
  uri: string;
  kind: "ttml" | "lrc" | "json";
  text: string;
  key?: string;
  name?: string;
  artists?: string;
  image?: string;
};
export type PluginPreferences = {
  settings: SettingsRecord;
  uiState: SettingsRecord;
  songOffsets: Record<string, number>;
  enhancements: SettingsRecord;
  playlistFolders: unknown[];
};
export type SettingsTransfer = {
  format: "lyssna-settings";
  version: 1;
  source: "plugin" | "standalone";
  exportedAt: string;
  plugin?: PluginPreferences;
  standalone?: { settings: SettingsRecord; storage?: Record<string, string> };
  lyrics: TransferLyrics[];
};

export const TRANSFER_LIMIT = 100 * 1024 * 1024;
export function isRecord(value: unknown): value is SettingsRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function requireRecord(value: unknown, name: string): asserts value is SettingsRecord {
  if (!isRecord(value)) throw new Error(`Invalid ${name} in the settings file.`);
}

function checkedField(key: string, value: unknown) {
  if (key === "__proto__" || key === "prototype" || key === "constructor") {
    throw new Error("Unsafe key in the settings file.");
  }
  return value;
}

// Check every decoded key, including unknown settings. For unusually deep
// files fall back to the original reviver and its native nesting limits.
function checkTransferKeys(value: unknown, depth: number): boolean {
  if (depth >= 128) return false;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (!checkTransferKeys(item, depth + 1)) return false;
    }
  } else if (isRecord(value)) {
    for (const key of Object.keys(value)) {
      const item = value[key];
      if (!checkTransferKeys(item, depth + 1)) return false;
      checkedField(key, item);
    }
  }
  return true;
}

function parseShallowTransfer(text: string) {
  const value: unknown = JSON.parse(text);
  if (checkTransferKeys(value, 0)) return value;
}

export function parseTransfer(text: string): SettingsTransfer {
  if (exceedsUtf8Limit(text, TRANSFER_LIMIT)) throw new Error("Settings files must be under 100 MB.");
  const value: unknown = parseShallowTransfer(text) ?? JSON.parse(text, checkedField);
  requireRecord(value, "file");
  if (value.format !== "lyssna-settings" || value.version !== 1) throw new Error("Choose a supported Lyssna settings export (version 1).");
  if (value.source !== "plugin" && value.source !== "standalone") throw new Error("Unknown settings source.");
  if (!value[value.source] || (!value.plugin && !value.standalone)) throw new Error("The export is missing its settings.");
  if (value.plugin !== undefined) {
    requireRecord(value.plugin, "plugin preferences");
    for (const key of ["settings", "uiState", "songOffsets", "enhancements"]) requireRecord(value.plugin[key], key);
    if (!Array.isArray(value.plugin.playlistFolders)) throw new Error("Invalid playlist folders.");
    const offsets = value.plugin.songOffsets as SettingsRecord;
    for (const uri of Object.keys(offsets)) {
      const offset = offsets[uri];
      if (!uri || uri.length > 512 || !isNumber(offset) || !Number.isFinite(offset) || Math.abs(offset) > 10_000) throw new Error("Invalid per-song offset.");
    }
  }
  if (value.standalone !== undefined) {
    requireRecord(value.standalone, "standalone preferences");
    requireRecord(value.standalone.settings, "standalone settings");
    if (value.standalone.storage !== undefined) {
      requireRecord(value.standalone.storage, "window preferences");
      if (Object.entries(value.standalone.storage).some(([key, item]) => !key.startsWith("lyssna.") || !isString(item))) throw new Error("Invalid window preferences.");
    }
  }
  if (!Array.isArray(value.lyrics) || value.lyrics.length > 10_000) throw new Error("Invalid local lyrics database (maximum 10,000 songs).");
  const seen = new Set<string>();
  for (const item of value.lyrics) {
    requireRecord(item, "lyric entry");
    if (!isString(item.uri) || item.uri.length > 512 || /[\x00-\x1f]/.test(item.uri)) throw new Error("Invalid lyric track URI.");
    if (item.key !== undefined && (!isString(item.key) || !/^[a-f0-9]{64}$/.test(item.key))) throw new Error("Invalid lyric key.");
    if (!item.uri && !item.key) throw new Error("A lyric entry has no track association.");
    if (!["ttml", "lrc", "json"].includes(String(item.kind)) || !isString(item.text) || exceedsUtf8Limit(item.text, 2_000_000)) throw new Error("Invalid lyric file (maximum 2 MB per song).");
    for (const key of ["name", "artists", "image"]) if (item[key] !== undefined && (!isString(item[key]) || (item[key] as string).length > 4096)) throw new Error("Invalid lyric metadata.");
    const identity = item.uri || String(item.key);
    if (seen.has(identity)) throw new Error("The export contains duplicate lyric tracks.");
    seen.add(identity);
  }
  return value as SettingsTransfer;
}

// Names in the plugin wire format mapped to the standalone settings keys.
const DIRECT_FIELDS: Record<string, string> = {
  playbackOffset: "lyric_offset_ms",
  animationFpsCap: "animation_fps_cap",
  animationFpsCapEnabled: "animation_fps_cap_enabled",
  coverArtAnimation: "cover_animation",
  liquidGlassDialogs: "liquid_glass",
  motionArtwork: "animated_covers",
  showNpvDynamicBg: "npv_ambience",
  spaceGravityMode: "space_gravity",
  enableExperimentalWordSync: "experimental_word_sync",
  rightAlignLyrics: "lyrics_right_align",
  duetLinePadding: "lyrics_wide_duet",
  creditsFollowLastLine: "lyrics_credits_follow",
  minimalLyricsMode: "lyrics_minimal",
  lineHoverBackground: "lyrics_line_hover",
  showNoLyricsNotice: "lyrics_no_lyrics_notice",
  showLyricsCacheActionButton: "lyrics_cache_button",
  scrollLeadEnabled: "lyrics_early_scroll",
  scrollLeadMs: "lyrics_early_scroll_ms",
  smoothScrolling: "lyrics_smooth_scroll",
  seekFadeCompensation: "lyrics_seek_compensation",
  showScrollToActiveButton: "lyrics_follow_button",
  releaseYearPosition: "lyrics_year_position",
  disableNpvLyrics: "lyrics_hide_npv",
  hideNpvLyricsWhenUnavailable: "lyrics_hide_npv_empty",
  staticBackgroundBlur: "lyrics_background_blur",
  animateFullscreenClose: "fullscreen_animate_close",
  ignoreMusixmatchWordSync: "lyrics_musixmatch_lines_only",
  rememberSettingsMenuLocation: "settings_remember_place",
  developerMode: "developer_mode",
  allowHidingSettings: "settings_allow_hiding",
  externalCinemaLyricsAllowed: "cinema_lyrics",
  ttmlMakerMode: "ttml_creator",
  "experiment:lyricsSkeleton": "lyrics_skeleton",
  "experiment:canvasImmersive": "canvas_lyrics",
  "experiment:newProgressBarStyling": "glass_seek",
  "experiment:keepOverlappingLines": "lyrics_keep_overlaps",
  "experiment:romajiAsWritten": "romaji_as_written",
};

// Materialize the pairs on the first import or export.
let directFields: [string, string][] | undefined;

const UI_FIELDS = [
  ["romanization", "romanized"],
  ["isNowBarOpen", "now_playing_open"],
  ["forceCompactMode", "lyrics_compact"],
] as const;

const CHOICES: readonly [string, string, SettingsRecord][] = [
  ["romanizationDisplay", "romanization_below", { underLine: true, replace: false }],
  ["rendererVisualStyle", "lyrics_simple", { bloom: true, spring: false }],
  ["viewControlsPosition", "lyrics_toolbar_bottom", { Top: false, Bottom: true }],
  ["hideHidingIcon", "settings_hide_buttons", { true: false, false: true }],
  ["escapeKeyFunction", "lyrics_escape_exits", { "Exit Fullscreen": false, "Exit Fully": true }],
  ["memeFormat", "lyrics_word_filter", { Off: "off", "Sentence case": "sentence", Gibberish: "gibberish", "all lowercase": "lower", "ALL UPPERCASE": "upper" }],
  ["pinnedFooterMode", "lyrics_pinned_footer", { Off: "off", "No Writers": "no_writers", Full: "full" }],
  ["alwaysShowInFullscreen", "fullscreen_always_show", { None: "none", Controls: "controls", Time: "time", Both: "both" }],
  ["showVolumeSliderFullscreen", "fullscreen_volume", { Off: "off", Left: "left", Right: "right", Below: "below" }],
  ["lyricsCacheAction", "lyrics_cache_action", { "all-current": "song", "current-state": "reload", "stored-cache": "all" }],
  ["staticBackgroundMode", "lyrics_background", { off: "animated", artistHeader: "artist", coverArt: "cover", color: "color", none: "none", legacy: "static", default: "animated", auto: "artist" }],
];

function mapped(input: SettingsRecord, toStandalone: boolean): SettingsRecord {
  const output: SettingsRecord = {};
  for (const [plugin, standalone] of (directFields ??= Object.entries(DIRECT_FIELDS))) {
    const from = toStandalone ? plugin : standalone;
    if (Object.hasOwn(input, from)) output[toStandalone ? standalone : plugin] = input[from];
  }
  for (const [plugin, standalone, choices] of CHOICES) {
    const value = input[toStandalone ? plugin : standalone];
    if (value === undefined) continue;
    if (toStandalone) {
      const key = String(value);
      if (Object.hasOwn(choices, key)) output[standalone] = choices[key];
    } else {
      // Aliases can share a value. Export the first matching plugin name.
      for (const key of Object.keys(choices)) {
        if (choices[key] !== value) continue;
        output[plugin] = plugin === "hideHidingIcon" ? key === "true" : key;
        break;
      }
    }
  }
  const size = input[toStandalone ? "lyricsSize" : "lyric_size"];
  if (isNumber(size) && Number.isFinite(size)) output[toStandalone ? "lyric_size" : "lyricsSize"] = toStandalone ? Math.min(72, Math.max(18, size * 36 / 100)) : Math.min(200, Math.max(60, size * 100 / 36));
  for (const [plugin, standalone] of [["lyricsSourceOrder", "lyrics_source_order"], ["disabledLyricsSources", "lyrics_sources_disabled"]]) {
    const value = input[toStandalone ? plugin : standalone];
    if (value === undefined) continue;
    const list: unknown = toStandalone && isString(value) ? JSON.parse(value) : value;
    if (!Array.isArray(list) || list.some(item => !isString(item))) throw new Error("Invalid lyrics source preferences.");
    output[toStandalone ? standalone : plugin] = toStandalone ? list : JSON.stringify(list);
  }
  const animatorFields = [["animatorPreset", "preset"], ["animatorDetail", "detail"], ["animatorCustom", "custom"], ["savedAnimatorPresets", "saved"], ["selectedAnimatorPresetId", "selected"]];
  const animator: SettingsRecord = {};
  for (const [plugin, standalone] of animatorFields) {
    const value = toStandalone ? input[plugin] : isRecord(input.lyrics_animator) ? input.lyrics_animator[standalone] : undefined;
    if (value !== undefined) {
      const converted = standalone !== "preset" ? value : toStandalone ? ({ Pixel: "Lyssna", Default: "Legacy" } as SettingsRecord)[value as string] ?? value : ({ Lyssna: "Pixel", Legacy: "Default" } as SettingsRecord)[value as string] ?? value;
      if (toStandalone) animator[standalone] = converted;
      else output[plugin] = converted;
    }
  }
  if (toStandalone && Object.keys(animator).length) output.lyrics_animator = animator;
  if (toStandalone && isBoolean(input.customFontEnabled)) {
    output.lyrics_font_enabled = input.customFontEnabled;
    output.lyric_font = isString(input.customFont) ? input.customFont : "";
  }
  if (!toStandalone && isString(input.lyric_font)) {
    output.customFont = input.lyric_font;
    output.customFontEnabled = isBoolean(input.lyrics_font_enabled)
      ? input.lyrics_font_enabled : input.custom_fonts_enabled !== false && !!input.lyric_font;
  }
  return output;
}

export function pluginPreferences(file: SettingsTransfer): PluginPreferences {
  const own = file.plugin ?? { settings: {}, uiState: {}, songOffsets: {}, enhancements: {}, playlistFolders: [] };
  if (file.source === "plugin" || !file.standalone) return own;
  const standalone = file.standalone.settings;
  const uiState = { ...own.uiState };
  for (const [plugin, key] of UI_FIELDS) if (isBoolean(standalone[key])) uiState[plugin] = standalone[key];
  const songOffsets = isRecord(standalone.lyric_song_offsets) ? standalone.lyric_song_offsets as Record<string, number> : own.songOffsets;
  const enhancements = { ...own.enhancements };
  if (isRecord(standalone.spotify_plus) && Array.isArray(standalone.spotify_plus.playlist_folders)) enhancements.playlistOverrideFolderIds = standalone.spotify_plus.playlist_folders;
  return { ...own, settings: { ...own.settings, ...mapped(standalone, false) }, uiState, songOffsets, enhancements };
}

export function standalonePreferences(file: SettingsTransfer): SettingsRecord {
  const own = file.standalone?.settings ?? {};
  if (file.source === "standalone" || !file.plugin) return own;
  const plugin = file.plugin;
  const result = { ...own, ...mapped(plugin.settings, true) };
  const savedFontToggle = own.lyrics_font_enabled ?? own.custom_fonts_enabled;
  if (isBoolean(savedFontToggle)) result.lyrics_font_enabled = savedFontToggle;
  for (const [key, standalone] of UI_FIELDS) if (isBoolean(plugin.uiState[key])) result[standalone] = plugin.uiState[key];
  result.lyric_song_offsets = plugin.songOffsets;
  if (Array.isArray(plugin.enhancements.playlistOverrideFolderIds)) result.spotify_plus = { playlist_folders: plugin.enhancements.playlistOverrideFolderIds };
  return result;
}

export function downloadTransfer(file: SettingsTransfer, prefix = "lyssna-settings"): void {
  const text = JSON.stringify(file, null, 2);
  parseTransfer(text);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${prefix}-${new Date().toISOString().replace(/[:.]/g, "-")}.lyssna.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
