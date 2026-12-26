import { readLocal, writeLocal, removeLocal } from "./local-storage";
import { creatorAutomations } from "./creator/automations";
import { shortcutGroups } from "./creator/creator-shortcuts";
import { KEY_ACTIONS } from "./creator/key-actions";
import { isRecord, type SettingsRecord } from "./lyssna/transfer-format";
import { defaults, readSettings, saveSettings, type Settings } from "./settings";
import { canSyncOffset, exportSongOffsets, importSongOffsets } from "./song-offsets";
import { isSongUri, spotifySongUri } from "./spotify-song";

// Explicit allowlist. New preferences stay local until the API supports them.
const shared = [
  "liquid_glass", "custom_fonts_enabled", "lyrics_font_enabled", "ui_font",
  "font_history", "lyric_size", "lyric_font", "lyric_offset_ms",
  "lyric_song_offsets", "reduce_motion", "cover_animation", "canvas_lyrics",
  "apple_animated_artwork", "lyrics_snowfall", "lyrics_snow_all", "lyrics_snow_density",
  "lyrics_snow_size", "lyrics_snow_speed", "lyrics_snow_wind", "lyrics_snow_music",
  "lyrics_snow_frost", "lyrics_snow_glow", "lyrics_new_year_countdown", "lyrics_new_year_fireworks",
  "lyrics_new_year_firework_volume", "lyrics_new_year_every_midnight", "lyrics_new_year_lower_music",
  "lyrics_visualiser", "lyrics_visualiser_opacity",
  "animation_fps_cap_enabled", "animation_fps_cap", "glass_seek", "romanized",
  "romanization_below", "romaji_as_written", "lyrics_translations", "lyrics_translation_below",
  "ttml_creator", "auto_record", "auto_record_prompt", "show_recording_prompt",
  "saved_audio_gain_db", "playlist_recording_progress", "ttml_reviewer", "experimental_word_sync",
  "estimate_syllables", "split_existing_words", "lyrics_animator", "lyrics_background",
  "lyrics_background_brightness", "lyrics_background_blur", "lyrics_pinned_footer", "lyrics_year_position",
  "lyrics_seek_compensation", "lyrics_simple", "lyrics_minimal", "lyrics_keep_overlaps",
  "lyrics_early_scroll", "lyrics_early_scroll_ms", "lyrics_smooth_scroll", "lyrics_follow_button",
  "lyrics_right_align", "lyrics_flip_duet", "lyrics_wide_duet", "lyrics_section_display",
  "lyrics_credits_follow", "lyrics_line_hover", "lyrics_skeleton", "lyrics_no_lyrics_notice",
  "lyrics_word_filter", "space_gravity", "gravity_max_rotation",
  "gravity_rotation_speed", "gravity_bounce", "gravity_current_line", "gravity_word_density",
  "lyrics_highlighter", "lyrics_rainbow", "pinned_lyric_effects", "lyrics_highlighter_color",
  "gravity_links", "gravity_link_width", "lyrics_compact", "cinema_lyrics",
  "cinema_window", "lyrics_hide_artwork", "lyrics_artwork_right", "lyrics_up_next",
  "lyrics_toolbar_bottom", "fullscreen_always_show", "fullscreen_volume", "fullscreen_animate_close",
  "lyrics_escape_exits", "lyrics_hide_npv", "lyrics_hide_npv_empty", "npv_ambience",
  "lyrics_cache_button", "lyrics_cache_action", "lyrics_source_order", "lyrics_sources_disabled",
  "lrcred_allow_ai_syncs", "lyrics_display_uncurated", "lyrics_apple_sync_preference", "settings_remember_place",
  "connection_status", "fullscreen_remember_state", "fullscreen_f_shortcut", "settings_allow_hiding",
  "settings_hide_buttons", "hidden_settings",
] as const satisfies readonly (keyof Settings)[];

const wireName = (key: keyof Settings) => key === "connection_status" ? "show_connection_status" : key;

// These controls rebuild their lists from the IDs known to this plugin.
function keepUnknown(patch: SettingsRecord, before: SettingsRecord, key: string, known: readonly string[]) {
  const previous = before[key];
  if (!Object.hasOwn(patch, key) || !Array.isArray(previous)) return;
  const next = Array.isArray(patch[key]) ? patch[key] : [];
  const extra = previous.filter(id => !known.includes(id) && !next.includes(id));
  if (extra.length) patch[key] = [...next, ...extra];
}

export function preparePatch(patch: SettingsRecord, before: SettingsRecord, replacing = false) {
  // Older baselines can otherwise send a null deletion for a now-local setting.
  for (const key of Object.keys(patch)) {
    if (!Object.hasOwn(cloudDefaults, key)) delete patch[key];
  }
  for (const key of ["lyrics_source_order", "lyrics_sources_disabled"]) {
    keepUnknown(patch, before, key, defaults.lyrics_source_order);
  }
  if (isRecord(patch.creator) && isRecord(before.creator)) {
    keepUnknown(patch.creator, before.creator, "hidden_shortcuts", shortcutGroups.flatMap(([, group]) => group.map(([id]) => id)));
    if (replacing) return; // The replacement already excludes other clients' options.
    // Creator writes complete forms. Never delete another client's actions or options.
    for (const key of ["keys", "split_options", "replace_options"]) {
      const map = patch.creator[key];
      if (isRecord(map)) for (const id of Object.keys(map)) if (map[id] === null) delete map[id];
    }
  }
}

function pluginValues(settings: Settings): SettingsRecord {
  const values: SettingsRecord = {};
  for (const key of shared) values[wireName(key)] = settings[key];
  values.lyric_song_offsets = exportSongOffsets(settings.lyric_song_offsets, "cloud");
  return values;
}

// Creator stores checkboxes as 1/0, enums as text and other preferences as JSON.
type Field = [string, string, "flag" | "text" | "json"];
let fields: { group: string; child?: string; key: string; format: Field[2] }[] | undefined;

function creatorFields() {
  return fields ??= ([
    ...["classic_tabs", "predict_after_pause", "replay_on_double_click", "suggest_duet", "auto_split_new_drafts",
      "auto_detect_bpm", "show_fix_ing_splits", "show_preview", "recording_export"]
      .map((name): Field => [name, name.replaceAll("_", "-"), "flag"]),
    ["sync_romanization", "sync-roman", "flag"],
    ["word_romanization", "word-roman", "flag"],
    ["keys", "keys", "json"],
    ["duet_primary_share", "duet-primary-share", "json"],
    ["automation_start", "automation-start", "text"],
    ...creatorAutomations.map(([id]): Field => ["automations." + id, "auto-" + id, "flag"]),
    ["romanization_view", "romanization-view", "text"],
    ["timing_assistance", "timing-assistance", "json"],
    ["beat_division", "spectrum-division", "json"],
    ["hidden_shortcuts", "unpinned-shortcuts", "json"],
    ["split_options", "split-options", "json"],
    ["replace_options", "replace-options", "json"],
    ["learned_splits", "splits", "json"],
    ["spectrogram.open", "spectrogram", "flag"],
    ["spectrogram.pitch_gain", "pitch-gain", "json"],
    ...["voice", "gain", "follow", "every_line", "centered", "snap", "zoom", "pitch_scale", "volume_scale",
      "palette", "color_stops"].map((name): Field => ["spectrogram." + name, "spectrum-" + name.replaceAll("_", "-"), "json"]),
  ] satisfies Field[]).map(([path, suffix, format]) => {
    const [group, child] = path.split(".");
    return { group, child, key: "lyssna.ttml-" + suffix, format };
  });
}

// Only replace settings this plugin can represent. Other clients may store
// extra preferences, shortcuts and non-Spotify tracks in the same document.
export function supportedPreferences(cloud: SettingsRecord): SettingsRecord {
  const result: SettingsRecord = {};
  for (const key of shared) {
    const name = wireName(key);
    if (Object.hasOwn(cloud, name)) result[name] = cloud[name];
  }
  if (isRecord(cloud.lyric_song_offsets)) {
    const offsets: SettingsRecord = {};
    for (const uri of Object.keys(cloud.lyric_song_offsets)) {
      if (isSongUri(uri)) offsets[uri] = cloud.lyric_song_offsets[uri];
    }
    result.lyric_song_offsets = offsets;
  }
  if (isRecord(cloud.lyrics_animator)) {
    result.lyrics_animator = Object.fromEntries(Object.entries(cloud.lyrics_animator)
      .filter(([key]) => ["preset", "detail", "custom", "saved", "selected"].includes(key)));
  }
  const creator: SettingsRecord = {};
  if (isRecord(cloud.creator)) {
    for (const { group, child } of creatorFields()) {
      const value = cloud.creator[group];
      if (!child) creator[group] = value;
      else if (isRecord(value)) ((creator[group] ??= {}) as SettingsRecord)[child] = value[child];
    }
    const options: Record<string, readonly string[]> = {
      keys: KEY_ACTIONS.map(([id]) => id),
      split_options: ["applyAll", "remember", "ignoreCase"],
      replace_options: ["replaceAll", "matchCase"],
    };
    for (const [key, ids] of Object.entries(options)) {
      const map = creator[key];
      if (isRecord(map)) creator[key] = Object.fromEntries(Object.entries(map).filter(([id]) => ids.includes(id)));
    }
  }
  result.creator = creator;
  return result;
}

function creatorValues(cloud?: SettingsRecord) {
  const result: SettingsRecord = {};
  for (const { group, child, key, format } of creatorFields()) {
    const raw = readLocal(key);
    if (cloud) {
      const parent = cloud[group];
      const value = child ? (isRecord(parent) ? parent[child] : undefined) : parent;
      if (value == null) {
        if (raw !== null) removeLocal(key);
      } else {
        const encoded = format === "text" ? String(value) : format === "flag" ? (value ? "1" : "0") : JSON.stringify(value);
        if (raw !== encoded) writeLocal(key, encoded);
      }
    } else if (raw !== null) {
      try {
        const value = format === "text" ? raw : format === "flag" ? raw === "1" : JSON.parse(raw);
        if (child) ((result[group] ??= {}) as SettingsRecord)[child] = value;
        else result[group] = value;
      } catch { /* Ignore a damaged local preference. */ }
    }
  }
  return result;
}

export const cloudDefaults = { ...pluginValues(defaults), lyrics_animator: { custom: {}, saved: [] }, creator: {} };

export function localPreferences(): SettingsRecord {
  const values = pluginValues(readSettings());
  values.creator = creatorValues();
  return values;
}

export function applyPreferences(cloud: SettingsRecord) {
  const current = readSettings();
  const next = { ...current };
  const target: SettingsRecord = next;
  for (const key of shared) {
    const value = cloud[wireName(key)] ?? defaults[key];
    if (key === "lyrics_animator" && isRecord(value)) {
      next.lyrics_animator = { custom: {}, saved: [], ...value };
    } else if (key === "lyric_song_offsets" && isRecord(value)) {
      next.lyric_song_offsets = importSongOffsets(value, "cloud");
      for (const id of Object.keys(current.lyric_song_offsets)) {
        if (!canSyncOffset(spotifySongUri(id))) next.lyric_song_offsets[id] = current.lyric_song_offsets[id];
      }
    } else target[key] = value;
  }
  creatorValues(isRecord(cloud.creator) ? cloud.creator : {});
  if (JSON.stringify(current) !== JSON.stringify(next)) saveSettings(next);
}
