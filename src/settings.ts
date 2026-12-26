import { readLocal, readLocalJson, writeLocalJson } from "./local-storage";
import { cleanAnimatorValues, cleanSavedPresets, type AnimatorSettings } from "./lyssna/animator-tuning";
import type { WordFilter } from "./lyssna/word-filter";

export const spotifyMix = "Spotify Mix";
export const maxBackgroundBrightness = 150;
export const gravityDensityRange: [number, number, number] = [50, 150, 1];
export const maxSavedAudioGainDb = 24;
export type AppleSyncPreference = "off" | "community" | "apple";
export type AppleAnimatedArtwork = "off" | "canvas" | "cover";
export type SectionDisplay = "off" | "colors" | "on";

export function normalizeSectionDisplay(value: unknown): SectionDisplay | undefined {
  if (value === "off" || value === "colors" || value === "on") return value;
  if (typeof value === "boolean") return value ? "on" : "off";
}

export function normalizeAppleSyncPreference(value: unknown, legacy: unknown): AppleSyncPreference | undefined {
  if (value === "off" || value === "community" || value === "apple") return value;
  if (typeof legacy === "boolean") return legacy ? "apple" : "off";
}

export function normalizeAppleAnimatedArtwork(value: unknown, legacy: unknown): AppleAnimatedArtwork | undefined {
  if (value === "off" || value === "canvas" || value === "cover") return value;
  if (typeof legacy === "boolean") return legacy ? "canvas" : "off";
}

export const defaults = {
  liquid_glass: false,
  custom_fonts_enabled: true,
  lyrics_font_enabled: true,
  ui_font: "",
  font_history: [] as string[],
  lyric_size: 36,
  lyric_font: "",
  lyric_offset_ms: 0,
  lyric_song_offsets: {} as Record<string, number>,
  reduce_motion: false,
  cover_animation: true,
  canvas_lyrics: true,
  apple_animated_artwork: "canvas" as AppleAnimatedArtwork,
  lyrics_snowfall: true,
  lyrics_snow_all: false,
  lyrics_snow_density: 100,
  lyrics_snow_size: 100,
  lyrics_snow_speed: 100,
  lyrics_snow_wind: 0,
  lyrics_snow_music: true,
  lyrics_snow_frost: false,
  lyrics_snow_glow: false,
  lyrics_new_year_countdown: true,
  lyrics_new_year_fireworks: true,
  lyrics_new_year_firework_volume: 30,
  lyrics_new_year_every_midnight: false,
  lyrics_new_year_lower_music: true,
  lyrics_visualiser: false,
  lyrics_visualiser_opacity: 40,
  animation_fps_cap_enabled: false,
  animation_fps_cap: 60,
  glass_seek: true,
  romanized: false,
  romanization_below: true,
  romaji_as_written: true,
  lyrics_translations: false,
  lyrics_translate: true,
  lyrics_translation_below: true,
  ttml_creator: false,
  auto_record: false,
  auto_record_prompt: true,
  recording_retry_missing: true,
  show_recording_prompt: true,
  recording_prompt_seen: false,
  saved_audio_gain_db: 0,
  recording_output: "",
  playlist_recording_progress: false,
  diagnostic_logging: undefined as boolean | undefined,
  ttml_reviewer: "off" as "off" | "temporary" | "always",
  experimental_word_sync: false,
  estimate_syllables: true,
  split_existing_words: false,
  lyrics_animator: {} as AnimatorSettings,
  lyrics_background: "animated" as "animated" | "static" | "cover" | "artist" | "color" | "none",
  lyrics_background_brightness: 100,
  lyrics_background_blur: 0,
  lyrics_pinned_footer: "no_writers" as "off" | "no_writers" | "full",
  lyrics_year_position: "left" as "off" | "left" | "right",
  lyrics_seek_compensation: true,
  lyrics_simple: false,
  lyrics_minimal: false,
  lyrics_keep_overlaps: true,
  lyrics_early_scroll: true,
  lyrics_early_scroll_ms: 200,
  lyrics_smooth_scroll: true,
  lyrics_compact_snap: true,
  lyrics_follow_button: true,
  lyrics_right_align: false,
  lyrics_flip_duet: false,
  lyrics_wide_duet: true,
  lyrics_section_display: "on" as SectionDisplay,
  lyrics_credits_follow: false,
  lyrics_line_hover: false,
  lyrics_skeleton: true,
  lyrics_no_lyrics_notice: true,
  lyrics_word_filter: "off" as WordFilter,
  space_gravity: false,
  gravity_max_rotation: 180,
  gravity_rotation_speed: 100,
  gravity_bounce: false,
  gravity_current_line: false,
  gravity_word_density: 100,
  lyrics_highlighter: false,
  lyrics_rainbow: false,
  pinned_lyric_effects: ["romanized"] as string[],
  lyrics_highlighter_color: "#d4b80f",
  gravity_links: true,
  gravity_link_width: 100,
  lyrics_compact: false,
  cinema_lyrics: true,
  cinema_window: false,
  lyrics_hide_artwork: false,
  lyrics_artwork_right: false,
  lyrics_up_next: true,
  lyrics_toolbar_bottom: false,
  fullscreen_always_show: "none" as "none" | "controls" | "time" | "both",
  fullscreen_volume: "off" as "off" | "left" | "right" | "below",
  fullscreen_animate_close: false,
  lyrics_escape_exits: false,
  // The desktop and cloud setting only distinguishes closing lyrics from keeping them.
  lyrics_escape_to_cinema: false,
  lyrics_hide_npv: false,
  lyrics_hide_npv_empty: false,
  npv_ambience: true,
  lyrics_cache_button: true,
  lyrics_cache_action: "song" as "song" | "reload" | "all",
  lyrics_source_order: ["local", "lyssna", "apple", "unison", "spotify", "lrcred", "lrclib"] as string[],
  lyrics_sources_disabled: ["unison", "lrclib"] as string[],
  lrcred_allow_ai_syncs: false,
  lyrics_display_uncurated: false,
  lyrics_apple_sync_preference: "off" as AppleSyncPreference,
  settings_remember_place: true,
  connection_status: false,
  fullscreen_remember_state: false,
  fullscreen_f_shortcut: false,
  settings_allow_hiding: false,
  settings_hide_buttons: true,
  hidden_settings: [] as string[],
};

export type Settings = typeof defaults;

export function escapeDestination(settings: Settings) {
  return settings.lyrics_escape_exits ? "fully" : settings.lyrics_escape_to_cinema ? "cinema" : "fullscreen";
}

const key = "lyssna-lyrics.settings.v1";
export const settingsEvent = "lyssna-lyrics:settings";
type StoredSettings = Partial<Settings> & {
  auto_record_skip_complete?: boolean;
  lyrics_sections?: boolean;
  theme?: unknown;
  saved_audio_trim_db?: unknown;
  legacy_preferences_migrated?: boolean;
  desktop_animator_default_applied?: boolean;
  animated_covers_default_applied?: boolean;
  animated_covers?: boolean;
  lrcred_default_applied?: boolean;
  romanization_pin_default_applied?: boolean;
  lyrics_credit_lyssna?: boolean;
  lyrics_prefer_apple?: boolean;
  lyrics_prefer_apple_word_sync?: boolean;
  sync_other_plugin_preferences?: boolean;
};

// These stored fields guide migrations but are never live settings.
const legacyFields: Record<Exclude<keyof StoredSettings, keyof Settings>, true> = {
  auto_record_skip_complete: true,
  lyrics_sections: true,
  theme: true,
  saved_audio_trim_db: true,
  legacy_preferences_migrated: true,
  desktop_animator_default_applied: true,
  animated_covers_default_applied: true,
  animated_covers: true,
  lrcred_default_applied: true,
  romanization_pin_default_applied: true,
  lyrics_credit_lyssna: true,
  lyrics_prefer_apple: true,
  lyrics_prefer_apple_word_sync: true,
  sync_other_plugin_preferences: true,
};

function mergeSettings(saved: StoredSettings) {
  const settings = { ...defaults };
  const target: Record<string, unknown> = settings;
  for (const field of Object.keys(saved)) {
    if (Object.hasOwn(defaults, field)) target[field] = saved[field as keyof Settings];
    else if (!Object.hasOwn(legacyFields, field)) {
      // Preserve future fields as own data properties, just like object spread.
      Object.defineProperty(settings, field, Object.getOwnPropertyDescriptor(saved, field)!);
    }
  }
  return settings;
}

function readRecord() {
  const saved = readLocalJson(key) as StoredSettings | null;
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

export function legacyPreferencesMigrated() {
  try { return readRecord().legacy_preferences_migrated === true; }
  catch { return false; }
}

export function hasSavedSettings() {
  return readLocal(key) !== null;
}

// Only flags that pass through readSettings without normalization belong here.
type DirectFlag = "liquid_glass" | "reduce_motion" | "lyrics_hide_npv" | "fullscreen_f_shortcut" |
  "fullscreen_remember_state" | "playlist_recording_progress" | "recording_retry_missing";

export function readSettingFlag(flag: DirectFlag) {
  try {
    const saved = readRecord();
    if (Object.hasOwn(saved, flag)) return saved[flag]!;
  } catch { /* Use the same defaults as readSettings. */ }
  return defaults[flag];
}

export function readSettings(): Settings {
  try {
    const saved = readRecord();
    const settings = mergeSettings(saved);
    // Snowfall used to control all seasonal effects.
    settings.lyrics_new_year_countdown = saved.lyrics_new_year_countdown ?? settings.lyrics_snowfall;
    settings.lyrics_new_year_fireworks = saved.lyrics_new_year_fireworks ?? settings.lyrics_snowfall;
    for (const key of ["lyrics_snow_density", "lyrics_snow_size", "lyrics_snow_speed", "lyrics_snow_wind"] as const) {
      const min = key === "lyrics_snow_wind" ? -100 : key === "lyrics_snow_size" ? 50 : 25;
      const max = key === "lyrics_snow_wind" ? 100 : 200;
      settings[key] = Number.isFinite(settings[key]) ? Math.max(min, Math.min(max, settings[key])) : defaults[key];
    }
    // Older builds persisted an empty toolbar by default. Respect later unpins.
    if (!Array.isArray(saved.pinned_lyric_effects) ||
        (!saved.romanization_pin_default_applied && !saved.pinned_lyric_effects.length)) {
      settings.pinned_lyric_effects = defaults.pinned_lyric_effects;
    }
    settings.lyrics_section_display = normalizeSectionDisplay(saved.lyrics_section_display) ??
      normalizeSectionDisplay(saved.lyrics_sections) ?? defaults.lyrics_section_display;
    settings.lyrics_apple_sync_preference = normalizeAppleSyncPreference(saved.lyrics_apple_sync_preference, saved.lyrics_prefer_apple_word_sync)
      ?? defaults.lyrics_apple_sync_preference;
    // Older builds saved Off by default until they tracked a deliberate choice.
    settings.apple_animated_artwork = normalizeAppleAnimatedArtwork(saved.apple_animated_artwork,
      saved.animated_covers_default_applied ? saved.animated_covers : undefined) ?? defaults.apple_animated_artwork;
    const disabled = Array.isArray(saved.lyrics_sources_disabled) ? saved.lyrics_sources_disabled : defaults.lyrics_sources_disabled;
    if (!saved.lrcred_default_applied && disabled.length === 3 && ["lrcred", "lrclib", "netease"].every(id => disabled.includes(id))) {
      settings.lyrics_sources_disabled = defaults.lyrics_sources_disabled;
    } else {
      settings.lyrics_sources_disabled = disabled.filter(id => id !== "netease");
    }
    settings.lyrics_source_order = Array.isArray(saved.lyrics_source_order)
      ? saved.lyrics_source_order.filter(id => id !== "netease") : defaults.lyrics_source_order;
    settings.lyrics_font_enabled = saved.lyrics_font_enabled ?? settings.custom_fonts_enabled;
    const yearPosition = saved.lyrics_year_position;
    if (yearPosition !== "off" && yearPosition !== "left" && yearPosition !== "right") {
      settings.lyrics_year_position = defaults.lyrics_year_position;
    }
    const brightness = settings.lyrics_background_brightness;
    settings.lyrics_background_brightness = Number.isFinite(brightness)
      ? Math.max(0, Math.min(maxBackgroundBrightness, Math.round(brightness))) : defaults.lyrics_background_brightness;
    const density = settings.gravity_word_density;
    for (const key of ["gravity_max_rotation", "gravity_rotation_speed"] as const) {
      const limit = key === "gravity_max_rotation" ? 180 : 300;
      settings[key] = Number.isFinite(settings[key])
        ? Math.max(0, Math.min(limit, settings[key])) : defaults[key];
    }
    const [min, max, step] = gravityDensityRange;
    settings.gravity_word_density = Number.isFinite(density)
      ? Math.max(min, Math.min(max, Math.round(density / step) * step)) : defaults.gravity_word_density;
    const savedAudioGain = settings.saved_audio_gain_db;
    settings.saved_audio_gain_db = Number.isFinite(savedAudioGain)
      ? Math.max(0, Math.min(maxSavedAudioGainDb, savedAudioGain)) : defaults.saved_audio_gain_db;
    const animator = settings.lyrics_animator;
    settings.lyrics_animator = animator ? {
      ...animator,
      custom: cleanAnimatorValues(animator.custom),
      saved: cleanSavedPresets(animator.saved),
    } : {};
    return settings;
  } catch {
    return { ...defaults };
  }
}

export function restoreDesktopAnimatorDefault() {
  let saved: StoredSettings;
  try { saved = readRecord(); }
  catch { return; }
  if (!saved.legacy_preferences_migrated || saved.desktop_animator_default_applied ||
      saved.sync_other_plugin_preferences || saved.lyrics_animator?.preset !== "Legacy") return;
  const settings = readSettings();
  saveSettings({ ...settings, lyrics_animator: { ...settings.lyrics_animator, preset: "Lyssna" } }, true);
}

export function saveSettings(settings: Settings, migrated = legacyPreferencesMigrated()) {
  writeLocalJson(key, {
    ...settings, legacy_preferences_migrated: migrated, desktop_animator_default_applied: true,
    animated_covers_default_applied: true, lrcred_default_applied: true,
    romanization_pin_default_applied: true,
    // Older builds still read these toggles.
    lyrics_sections: settings.lyrics_section_display !== "off",
    animated_covers: settings.apple_animated_artwork !== "off",
    lyrics_prefer_apple_word_sync: settings.lyrics_apple_sync_preference === "apple",
  });
  window.dispatchEvent(new Event(settingsEvent));
}
