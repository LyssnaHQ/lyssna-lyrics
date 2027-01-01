import { clamp01 } from "./unit-interval";
import { isString } from "./value-types";
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { pageZoom, useDisplayScale } from "./display-scale";
import { FeedbackNotice } from "./feedback-notice";
import { getGlyphProbe, glyphProbeFamily } from "./fonts/glyph-probe-context";
import { hangulFamily, hangulSample, loadHangul } from "./fonts/hangul";
import type { Lyrics } from "./lyssna/types";
import { Toggle } from "./lyssna/toggle";
import { readSettings, spotifyMix, type Settings } from "./settings";
import { SuggestionInput } from "./suggestion-input";

type FontField = "ui_font" | "lyric_font";
const defaultLabel = "Default";
const systemSuggestions = ["Segoe UI", "Arial", "Georgia", "Verdana", "Trebuchet MS", "Consolas"];
const cjkFallback = '"Lyssna CJK", "Lyssna Han", sans-serif';
const appFallback = `"Lyssna Metropolis", "Lyssna Vazirmatn", "Segoe UI Variable Text", "Segoe UI", Arial, ${hangulFamily}, ${cjkFallback}`;
const lyricFaces = '"Lyssna Inter", "Lyssna Vazirmatn", "Segoe UI"';
const lyricFallback = `${lyricFaces}, ${hangulFamily}, ${cjkFallback}`;
const fontToggle = { lyric_font: "lyrics_font_enabled", ui_font: "custom_fonts_enabled" } as const;

function fontChoice(value?: string) {
  const family = isString(value) ? value.trim() : "";
  if (!family || family.length > 100 || /[\x00-\x1f\x7f]/.test(family) || /^(Lyssna|SpotiFlex)Font_/i.test(family) || /^(?:app )?default$/i.test(family)) return "";
  if (/^spotify\s*mix(?:\s*ui)?$/i.test(family)) return spotifyMix;
  return family;
}

function fontFamily(family: string) {
  return `"${family.replace(/["\\]/g, "\\$&")}"`;
}

async function installedFontAvailable(family: string, page: Document, sample = "AWzm90中あ한عאअกЖΩሀ★♫\uE000\uF000", weight = 400) {
  const font = `${weight} 28px ${fontFamily(family)}`;
  const probe = await getGlyphProbe(page);
  if (!probe) return false;
  try { await page.fonts.load(font, sample); } catch { return false; }
  probe.font = `28px ${glyphProbeFamily}`;
  const characters = Array.from(sample).filter((character) => probe.measureText(character).width === 0);
  probe.font = `${font}, ${glyphProbeFamily}`;
  return characters.some((character) => probe.measureText(character).width > 0);
}

function uniqueFamilies(families: readonly string[]) {
  const seen = new Set<string>();
  return families.filter((family) => {
    const key = family.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function stack(family: string | undefined, fallback: string) {
  if (!family) return fallback;
  const chosen = family === spotifyMix ? 'var(--encore-body-font-stack, "SpotifyMixUI")' : fontFamily(family);
  return `${chosen}, ${fallback}`;
}

// Changing the order once the face is ready makes Chromium reshape runs
// that were first painted with the custom font's missing glyph.
export function useHangulFont(page: Document, lyrics: Lyrics | undefined, settings: Settings) {
  const family = settings.lyrics_font_enabled ? fontChoice(settings.lyric_font) : "";
  const sample = useMemo(() => {
    if (!lyrics) return;
    for (const line of lyrics.lines) {
      const character = hangulSample(line.text) ?? hangulSample(line.reading?.text) ?? hangulSample(line.translatedLine?.text);
      if (character) return character;
    }
  }, [lyrics]);
  const [ready, setReady] = useState<{ page: Document; family: string; sample: string }>();
  useLayoutEffect(() => {
    if (!sample) return;
    let active = true;
    const custom = family && family !== spotifyMix && installedFontAvailable(family, page, sample, 700);
    void Promise.all([loadHangul(page, sample), custom]).then(([faces, supported]) => {
      if (active && faces?.length && !supported) setReady({ page, family, sample });
    });
    return () => { active = false; };
  }, [page, sample, family]);
  if (ready?.page !== page || ready.family !== family || ready.sample !== sample) return;
  return { "--lyric-font": `${hangulFamily}, ${stack(family, lyricFaces)}, ${cjkFallback}` } as CSSProperties;
}

function lyricScale(view: Window) {
  // Use logical display dimensions so resizing Spotify only reflows the lines.
  // Interpolate from 75% on a 900px display to 100% at 1440px and above.
  const shortSide = Math.min(view.screen.width, view.screen.height);
  const progress = shortSide > 0 ? clamp01((shortSide - 900) / 540) : 1;
  return (0.75 + 0.25 * progress) / pageZoom(view);
}

export function useLyricSizeStyles(view: Window, size: number, sidebar = false) {
  const scale = useDisplayScale(view, lyricScale);
  const pixels = sidebar ? size : Math.round(size * 1.6);
  return { "--lyric-size": `${pixels * scale}px`, "--lyrics-display-scale": scale };
}

// The main view and its dialogs normally use the same two fonts. Compare
// the enabled names directly so unrelated settings changes can share styles.
let lastFonts: { app: string; lyric: string; styles: CSSProperties } | undefined;

export function appFontStyles(settings: Settings): CSSProperties {
  const app = settings.custom_fonts_enabled ? settings.ui_font : "";
  const lyric = settings.lyrics_font_enabled ? settings.lyric_font : "";
  if (lastFonts && lastFonts.app === app && lastFonts.lyric === lyric) return lastFonts.styles;
  const family = fontChoice(lyric);
  const lyrics = stack(family, lyricFallback);
  const styles = {
    fontFamily: stack(fontChoice(app), appFallback),
    "--lyric-font": lyrics,
    "--lyric-detail-font": family ? lyrics : undefined,
  } as CSSProperties;
  if (isString(app) && isString(lyric) && app.length <= 100 && lyric.length <= 100) {
    lastFonts = { app, lyric, styles };
  }
  return styles;
}

export function copySpotifyFonts(page: Document) {
  const css: string[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules) {
      if (rule.type !== CSSRule.FONT_FACE_RULE) continue;
      const family = (rule as CSSFontFaceRule).style.getPropertyValue("font-family").replace(/["']/g, "").trim();
      if (!/^(SpotifyMixUI(?:-\w+)?|DevanagariFallback)$/i.test(family)) continue;
      css.push(rule.cssText.replace(/url\((?:"([^"]+)"|'([^']+)'|([^\s)]+))\)/g, (_match, double, single, bare) =>
        `url(${JSON.stringify(new URL(double ?? single ?? bare, sheet.href ?? document.baseURI).href)})`));
    }
  }
  if (!css.length) return;
  const stylesheet = page.createElement("style");
  stylesheet.textContent = css.join("\n");
  page.head.append(stylesheet);
  const families = getComputedStyle(document.body).getPropertyValue("--encore-body-font-stack");
  if (families.trim()) page.documentElement.style.setProperty("--encore-body-font-stack", families);
}

export function FontControl({ field, settings, change, view, showErrors = true }: {
  field: FontField; settings: Settings; change(patch: Partial<Settings>): void; view: Window;
  showErrors?: boolean;
}) {
  const label = field === "lyric_font" ? "Lyrics font" : "App font";
  const value = fontChoice(settings[field]);
  const enabled = settings[fontToggle[field]];
  const id = useId();
  const attempt = useRef(0);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const history = (Array.isArray(settings.font_history) ? settings.font_history : []).map(fontChoice).filter(Boolean);
  const options = uniqueFamilies([defaultLabel, spotifyMix, ...(value ? [value] : []), ...history, ...systemSuggestions]);

  function finish(family?: string) {
    setDraft(undefined);
    if (family === undefined || !enabled) return;
    const request = ++attempt.current;
    const chosen = fontChoice(family);
    setError("");
    if (!chosen || chosen === spotifyMix) {
      if (chosen !== value) change({ [field]: chosen });
      return;
    }
    void installedFontAvailable(chosen, view.document).then((available) => {
      if (request !== attempt.current) return;
      if (!available) {
        if (showErrors) setError(`Couldn't load ${chosen}.`);
        return;
      }
      const recent = readSettings().font_history;
      const remembered = (Array.isArray(recent) ? recent : []).map(fontChoice).filter(Boolean);
      change({ [field]: chosen, font_history: uniqueFamilies([chosen, ...remembered]) });
    });
  }

  return <div className="lyssna-font-choice">
    <SuggestionInput key={String(enabled)} view={view} label={label} className="settings-select" options={options}
      value={draft ?? (value || defaultLabel)} selected={value || defaultLabel} disabled={!enabled}
      placeholder={defaultLabel} maxLength={100} aria-invalid={!!error || undefined}
      aria-describedby={error ? `${id}-error` : undefined}
      onChange={next => { ++attempt.current; setError(""); setDraft(next); }} onChoose={finish} onFinish={finish}>
      {error && <FeedbackNotice id={`${id}-error`} tone="error">{error}</FeedbackNotice>}
    </SuggestionInput>
    <Toggle label={`Use custom ${label.toLowerCase()}`} checked={enabled} onChange={(checked) => {
      ++attempt.current;
      setError("");
      finish();
      change({ [fontToggle[field]]: checked });
    }} />
  </div>;
}
