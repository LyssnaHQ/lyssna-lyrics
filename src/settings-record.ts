import { readLocalJson } from "./local-storage";
import type { Settings } from "./settings";

export const settingsKey = "lyssna-lyrics.settings.v1";
export type StoredSettings = Partial<Settings> & {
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

export function readSettingsRecord() {
  const saved = readLocalJson(settingsKey) as StoredSettings | null;
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}
