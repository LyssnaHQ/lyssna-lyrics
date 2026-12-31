import { isBoolean, isNumber, isString, isStringArray } from "./value-types";
import { listLocalLyrics, saveLocalLyrics } from "./local-lyrics";
import { orderedSources, sourceIds } from "./lyric-sources";
import { cleanAnimatorValues, cleanSavedPresets } from "./lyssna/animator-tuning";
import { downloadTransfer, isRecord, parseTransfer, pluginPreferences, standalonePreferences, TRANSFER_LIMIT, type SettingsTransfer } from "./lyssna/transfer-format";
import { defaults, normalizeAppleAnimatedArtwork, normalizeAppleSyncPreference, normalizeSectionDisplay, type Settings } from "./settings";
import { exportSongOffsets, importSongOffsets } from "./song-offsets";
import { isSongUri } from "./spotify-song";

export async function exportSettings(settings: Settings) {
  const offsets = exportSongOffsets(settings.lyric_song_offsets, "backup");
  const { recording_output: _device, seasonal_utc_offset: _offset, ...portable } = settings;
  const file: SettingsTransfer = {
    format: "lyssna-settings", version: 1, source: "standalone", exportedAt: new Date().toISOString(),
    standalone: { settings: {
      ...portable, lyric_song_offsets: offsets,
      lyrics_sections: settings.lyrics_section_display !== "off",
      animated_covers: settings.apple_animated_artwork !== "off",
      lyrics_prefer_apple_word_sync: settings.lyrics_apple_sync_preference === "apple",
    } }, lyrics: await listLocalLyrics(),
  };
  const plugin = pluginPreferences(file);
  const { enhancements: _enhancements, ...pluginSettings } = plugin;
  downloadTransfer({ ...file, source: "plugin", plugin: { ...pluginSettings, enhancements: {} } }, "lyssna-lyrics");
}

const choices = {
  ttml_reviewer: ["off", "temporary", "always"],
  lyrics_background: ["animated", "static", "cover", "artist", "color", "none"],
  lyrics_pinned_footer: ["off", "no_writers", "full"],
  lyrics_year_position: ["off", "left", "right"],
  fullscreen_always_show: ["none", "controls", "time", "both"],
  fullscreen_volume: ["off", "left", "right", "below"],
  lyrics_word_filter: ["off", "sentence", "gibberish", "lower", "upper"],
  lyrics_cache_action: ["song", "reload", "all"],
  apple_animated_artwork: ["off", "canvas", "cover"],
};

export function validatePreferences(input: Record<string, unknown>) {
  const patch: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    if (key === "recording_output" || key === "seasonal_utc_offset") continue;
    const value = key === "lyrics_apple_sync_preference"
      ? normalizeAppleSyncPreference(input[key], input.lyrics_prefer_apple_word_sync)
      : key === "apple_animated_artwork" ? normalizeAppleAnimatedArtwork(input[key], input.animated_covers)
      : key === "lyrics_section_display" ? normalizeSectionDisplay(input[key]) ?? normalizeSectionDisplay(input.lyrics_sections)
      : input[key];
    if (value === undefined) continue;
    if (Object.hasOwn(choices, key)) {
      if (choices[key as keyof typeof choices].includes(String(value))) patch[key] = value;
    } else if (Array.isArray(fallback)) {
      if (isStringArray(value)) patch[key] = value;
    } else if (isNumber(fallback)) {
      if (isNumber(value) && Number.isFinite(value) && Math.abs(value) <= 10_000) patch[key] = value;
    } else if (isString(fallback)) {
      if (isString(value) && value.length <= 100) patch[key] = value;
    } else if (isBoolean(fallback) || key === "diagnostic_logging") {
      if (isBoolean(value)) patch[key] = value;
    } else if (isRecord(value)) {
      patch[key] = value;
    }
  }
  // Older backups used a single toggle that always prompted at startup.
  if (patch.auto_record === true && patch.auto_record_prompt === undefined) patch.auto_record_prompt = true;
  if (patch.lyrics_font_enabled === undefined && isBoolean(patch.custom_fonts_enabled)) {
    patch.lyrics_font_enabled = patch.custom_fonts_enabled;
  }
  if (Array.isArray(patch.lyrics_source_order)) patch.lyrics_source_order = orderedSources(patch.lyrics_source_order);
  if (Array.isArray(patch.lyrics_sources_disabled)) {
    patch.lyrics_sources_disabled = patch.lyrics_sources_disabled.filter(id => sourceIds.includes(id));
  }
  if (isRecord(patch.lyric_song_offsets)) {
    patch.lyric_song_offsets = importSongOffsets(patch.lyric_song_offsets, "backup");
  }
  if (isRecord(patch.lyrics_animator)) {
    const animator = patch.lyrics_animator;
    patch.lyrics_animator = {
      ...animator,
      ...(Object.hasOwn(animator, "custom") ? { custom: cleanAnimatorValues(animator.custom) } : {}),
      ...(Object.hasOwn(animator, "saved") ? { saved: cleanSavedPresets(animator.saved) } : {}),
    };
  }
  return patch as Partial<Settings>;
}

export async function importSettings(file: File) {
  if (file.size > TRANSFER_LIMIT) throw new Error("Settings files must be under 100 MB.");
  const transfer = parseTransfer(await file.text());
  const patch = validatePreferences(standalonePreferences(transfer));
  const ttml = transfer.lyrics.filter((entry) => entry.kind !== "json" && isSongUri(entry.uri));
  if (ttml.length) await saveLocalLyrics(ttml);
  return { patch, skipped: transfer.lyrics.length - ttml.length };
}
