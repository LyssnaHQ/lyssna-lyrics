import type { Settings } from "../settings";

export const languageModes = [["off", "Off"], ["inline", "Inline"], ["replace", "Replace"]] as const;
export type LanguageMode = (typeof languageModes)[number][0];
export type LanguageSetting = "romanized" | "lyrics_translations";

const inlineSetting = { romanized: "romanization_below", lyrics_translations: "lyrics_translation_below" } as const;

export function languageMode(settings: Settings, setting: LanguageSetting): LanguageMode {
  if (!settings[setting]) return "off";
  return settings[inlineSetting[setting]] ? "inline" : "replace";
}

export function languageModePatch(setting: LanguageSetting, mode: LanguageMode): Partial<Settings> {
  return mode === "off" ? { [setting]: false } : { [setting]: true, [inlineSetting[setting]]: mode === "inline" };
}
