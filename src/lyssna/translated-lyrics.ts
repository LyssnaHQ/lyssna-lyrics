import { useEffect, useMemo, useState } from "react";
import type { Settings } from "../settings";
import { languageMode, type LanguageMode } from "./language-mode";
import { lineText, missingTranslations, readTranslation } from "./translation";
import { vocalEnd } from "./lyric-motion";
import { wordGroups } from "./word-groups";
import { useRomanizedLyrics } from "./romanization";
import type { Line, Lyrics, Word } from "./types";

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

let segmenter: Intl.Segmenter | undefined;

function translatedWords(text: string, original: Line): Word[] {
  const authored = original.translation_words;
  if (authored?.some(word => word.end_ms > word.start_ms) &&
      lineText(authored.map(word => word.text).join("")) === lineText(text)) return authored;
  const source = original.words.filter(word => word.end_ms > word.start_ms);
  if (!source.length) return [];
  const tokens: string[] = [];
  let prefix = "";
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "word" });
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (isWordLike) {
      tokens.push(prefix + segment);
      prefix = "";
    } else if (prefix || !tokens.length || /^\s/u.test(segment)) prefix += segment;
    else tokens[tokens.length - 1] += segment;
  }
  if (!tokens.length) return [];
  tokens[tokens.length - 1] += prefix;

  const groups = wordGroups(source);
  const timeline = (groups.length === tokens.length ? groups.map(group => ({
    start_ms: group[0].start_ms,
    end_ms: Math.max(...group.map(word => word.end_ms)),
  })) : source).sort((a, b) => a.start_ms - b.start_ms);
  const end = vocalEnd(original);
  // Interpolate between real timed spans. A boundary between words keeps the gap in the source.
  const timeAt = (index: number, ending: boolean) => {
    const point = index * timeline.length / tokens.length;
    const slot = ending ? Math.ceil(point) - 1 : Math.floor(point);
    const word = timeline[slot];
    const limit = Math.min(word.end_ms, timeline[slot + 1]?.start_ms ?? end);
    return Math.round(word.start_ms + Math.max(0, limit - word.start_ms) * (point - slot));
  };
  return tokens.map((text, index) => ({
    text,
    start_ms: timeAt(index, false),
    end_ms: index + 1 === tokens.length ? end : timeAt(index + 1, true),
    estimated: true,
  }));
}

function displayTranslations(lyrics: Lyrics | undefined, original: Lyrics | undefined, mode: LanguageMode) {
  if (!lyrics || !original || mode === "off" || !lyrics.lines.some(line => line.translation.trim())) return lyrics;
  return { ...lyrics, lines: lyrics.lines.map((line, index) => {
    const text = line.translation.trim();
    if (!text) return line;
    const translated: Line = { ...line, text, words: original.synced ? translatedWords(text, original.lines[index]) : [],
      romanization: "", romanization_words: undefined, reading: undefined, translation: "", translation_words: undefined };
    return mode === "inline" ? { ...line, translatedLine: translated } : { ...translated, reading: line.reading };
  }) };
}

export function useLyricLanguageDisplay(lyrics: Lyrics | undefined, settings: Settings, romanizationBelow = settings.romanization_below) {
  const romanized = useRomanizedLyrics(lyrics, settings.romanized, romanizationBelow, settings.romaji_as_written);
  const translationMode = languageMode(settings, "lyrics_translations");
  return useMemo(() => displayTranslations(romanized, lyrics, translationMode), [romanized, lyrics, translationMode]);
}
