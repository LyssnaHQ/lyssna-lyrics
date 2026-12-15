import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { FeedbackNotice } from "./feedback-notice";
import { getGlyphProbe, glyphProbeFamily } from "./fonts/glyph-probe-context";
import { Toggle } from "./lyssna/setting-row";
import { readSettings, spotifyMix, type Settings } from "./settings";
import { SuggestionInput } from "./suggestion-input";

type FontField = "ui_font" | "lyric_font";
const defaultLabel = "Default";
const systemSuggestions = ["Segoe UI", "Arial", "Georgia", "Verdana", "Trebuchet MS", "Consolas"];
const appFallback = '"Lyssna Metropolis", "Lyssna Vazirmatn", "Segoe UI Variable Text", "Segoe UI", Arial, sans-serif';
const lyricFallback = '"Lyssna Inter", "Lyssna Vazirmatn", "Segoe UI", sans-serif';
const fontToggle = { lyric_font: "lyrics_font_enabled", ui_font: "custom_fonts_enabled" } as const;

function fontChoice(value?: string) {
  const family = typeof value === "string" ? value.trim() : "";
  if (!family || family.length > 100 || /[\x00-\x1f\x7f]/.test(family) || /^(Lyssna|SpotiFlex)Font_/i.test(family) || /^(?:app )?default$/i.test(family)) return "";
  if (/^spotify\s*mix(?:\s*ui)?$/i.test(family)) return spotifyMix;
  return family;
}

function selectedFont(settings: Settings, field: FontField) {
  return settings[fontToggle[field]] ? fontChoice(settings[field]) || undefined : undefined;
}

function fontFamily(family: string) {
  return `"${family.replace(/["\\]/g, "\\$&")}"`;
}

async function installedFontAvailable(family: string, page: Document) {
  const sample = "AWzm90中あ한عאअกЖΩሀ★♫\uE000\uF000";
  const font = `28px ${fontFamily(family)}`;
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

function pageZoom(view: Window) {
  // Chromium reports outerWidth before page zoom and innerWidth after it.
  // Snap common display scales to avoid jitter from rounded window dimensions.
  const ratio = view.devicePixelRatio;
  if (!view.innerWidth || !view.outerWidth || !ratio) return 1;
  const zoom = view.outerWidth / view.innerWidth;
  const scale = ratio / zoom;
  const backing = Math.round(scale * 4) / 4;
  if (backing < 0.75 || Math.abs(scale - backing) > 0.05) return 1;
  return ratio / backing;
}

function lyricScale(view: Window) {
  // Use logical display dimensions so resizing Spotify only reflows the lines.
  // Interpolate from 75% on a 900px display to 100% at 1440px and above.
  const shortSide = Math.min(view.screen.width, view.screen.height);
  const progress = shortSide > 0 ? Math.max(0, Math.min(1, (shortSide - 900) / 540)) : 1;
  return (0.75 + 0.25 * progress) / pageZoom(view);
}

export function useLyricSize(view: Window, size: number, sidebar = false) {
  const [scale, setScale] = useState(() => lyricScale(view));
  useLayoutEffect(() => {
    let resolution: MediaQueryList;
    const update = () => setScale(lyricScale(view));
    function watchResolution() {
      const { width, height } = view.screen;
      resolution = view.matchMedia(`(resolution: ${view.devicePixelRatio}dppx) and (device-width: ${width}px) and (device-height: ${height}px)`);
      resolution.addEventListener("change", watchResolution, { once: true });
      update();
    }
    watchResolution();
    view.addEventListener("resize", update);
    return () => {
      view.removeEventListener("resize", update);
      resolution.removeEventListener("change", watchResolution);
    };
  }, [view]);
  const pixels = sidebar ? size : Math.round(size * 1.6);
  return `${pixels * scale}px`;
}

export function appFontStyles(settings: Settings): CSSProperties {
  const app = selectedFont(settings, "ui_font");
  const lyrics = selectedFont(settings, "lyric_font");
  return {
    fontFamily: stack(app, appFallback),
    // Keep one stack for the song so only missing glyphs fall back.
    "--lyric-font": stack(lyrics, lyricFallback),
    "--lyric-detail-font": lyrics ? stack(lyrics, lyricFallback) : undefined,
  } as CSSProperties;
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
