import { useEffect, useMemo, useState } from "react";
import type { Settings } from "../settings";
import { languageMode, type LanguageMode } from "./language-mode";
import { lineText, missingTranslations, readTranslation } from "./translation";
import { translatedWords } from "./translation-timing";
import { useRomanizedLyrics } from "./romanization";
import type { Line, Lyrics } from "./types";

function targetLanguage() {
  const [language, region] = navigator.language.toLowerCase().split("-");
  if (language === "zh") return region === "tw" || region === "hk" || region === "hant" ? "zh-TW" : "zh-CN";
  return /^[a-z]{2,3}$/.test(language) ? language : "en";
}

function canTranslate(lyrics: Lyrics) {
  return !lyrics.instrumental && !lyrics.source.startsWith("Imported ") && lyrics.source !== "TTML Creator";
}

export function useTranslatedLyrics(lyrics: Lyrics | undefined, enabled: boolean, submittedLyrics?: Lyrics) {
  const [result, setResult] = useState<{ original: Lyrics; translated: Lyrics }>();
  const missing = useMemo(() => {
    if (!enabled || !lyrics || lyrics.instrumental || (!submittedLyrics && !canTranslate(lyrics))) return [];
    // Review previews are backed by a submitted revision. Only its text can go to the translator.
    const submittedText = submittedLyrics && new Set(submittedLyrics.lines.map(line => lineText(line.text)));
    return missingTranslations(lyrics.lines, line => line.text, submittedText, 250);
  }, [enabled, lyrics, submittedLyrics]);
  useEffect(() => {
    if (!lyrics || !missing.length) return;
    let active = true;
    void readTranslation(missing, targetLanguage()).then(translations => {
      if (!active || !translations.size) return;
      setResult({ original: lyrics, translated: { ...lyrics, lines: lyrics.lines.map(line => {
        if (line.translation?.trim()) return line;
        const translation = translations.get(lineText(line.text));
        return translation ? { ...line, translation } : line;
      }) } });
    });
    return () => { active = false; };
  }, [lyrics, missing]);
  return enabled && result && result.original === lyrics ? result.translated : lyrics;
}

function displayTranslations(lyrics: Lyrics | undefined, original: Lyrics | undefined, mode: LanguageMode) {
  if (!lyrics || !original || mode === "off" || !lyrics.lines.some(line => line.translation.trim())) return lyrics;
  const segments = new Map<string, string[]>();
  return { ...lyrics, lines: lyrics.lines.map((line, index) => {
    const text = line.translation.trim();
    if (!text) return line;
    const translated: Line = { ...line, text, words: original.synced ? translatedWords(text, original.lines[index], segments) : [],
      romanization: "", romanization_words: undefined, reading: undefined, translation: "", translation_words: undefined };
    return mode === "inline" ? { ...line, translatedLine: translated } : { ...translated, reading: line.reading };
  }) };
}

export function useLyricLanguageDisplay(lyrics: Lyrics | undefined, settings: Settings, romanizationBelow = settings.romanization_below) {
  const romanized = useRomanizedLyrics(lyrics, settings.romanized, romanizationBelow, settings.romaji_as_written);
  const translationMode = languageMode(settings, "lyrics_translations");
  return useMemo(() => displayTranslations(romanized, lyrics, translationMode), [romanized, lyrics, translationMode]);
}
