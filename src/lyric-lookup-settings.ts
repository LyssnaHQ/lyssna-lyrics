import { isBoolean } from "./value-types";
import { readSettingsRecord, type StoredSettings } from "./settings-record";

export type AppleSyncPreference = "off" | "community" | "apple";

export function normalizeAppleSyncPreference(value: unknown, legacy: unknown): AppleSyncPreference | undefined {
  if (value === "off" || value === "community" || value === "apple") return value;
  if (isBoolean(legacy)) return legacy ? "apple" : "off";
}

export const offsetDefaults = {
  lyric_offset_ms: 0,
  lyric_song_offsets: {} as Record<string, number>,
};

// Order here is the default priority. Keep the display copy in the main
// plugin so the standalone lookup does not pull in the settings panel.
export const sourceIds = ["local", "lyssna", "apple", "unison", "spotify", "lrcred", "lrclib"] as const;
export type LyricSource = (typeof sourceIds)[number];

export const sourceDefaults = {
  lyrics_source_order: [...sourceIds] as string[],
  lyrics_sources_disabled: ["unison", "lrclib"] as string[],
  lrcred_allow_ai_syncs: false,
  lyrics_display_uncurated: false,
  lyrics_apple_sync_preference: "off" as AppleSyncPreference,
};

export function applySourcePreferences(settings: typeof sourceDefaults, saved: StoredSettings) {
  settings.lyrics_apple_sync_preference = normalizeAppleSyncPreference(saved.lyrics_apple_sync_preference, saved.lyrics_prefer_apple_word_sync)
    ?? sourceDefaults.lyrics_apple_sync_preference;
  const disabled = Array.isArray(saved.lyrics_sources_disabled) ? saved.lyrics_sources_disabled : sourceDefaults.lyrics_sources_disabled;
  if (!saved.lrcred_default_applied && disabled.length === 3 && ["lrcred", "lrclib", "netease"].every(id => disabled.includes(id))) {
    settings.lyrics_sources_disabled = sourceDefaults.lyrics_sources_disabled;
  } else {
    settings.lyrics_sources_disabled = disabled.filter(id => id !== "netease");
  }
  settings.lyrics_source_order = Array.isArray(saved.lyrics_source_order)
    ? saved.lyrics_source_order.filter(id => id !== "netease") : sourceDefaults.lyrics_source_order;
}

// Standalone lyric requests never need appearance or animator settings.
// Keep source migrations identical to the full settings reader.
export function readLookupSettings() {
  try {
    const saved = readSettingsRecord();
    const settings = { ...offsetDefaults, ...sourceDefaults };
    const target: Record<string, unknown> = settings;
    for (const key of Object.keys(settings)) {
      if (Object.hasOwn(saved, key)) target[key] = saved[key as keyof typeof settings];
    }
    applySourcePreferences(settings, saved);
    return settings;
  } catch {
    return { ...offsetDefaults, ...sourceDefaults };
  }
}
