import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import { diagnosticLoggingEnabled, logDiagnostic, subscribeDiagnosticLogging, type DiagnosticFields } from "../diagnostics";
import type { Settings } from "../settings";
import { animatorValues, presetOf } from "./animator-tuning";
import type { Lyrics } from "./types";

type Snapshot = {
  lyrics: Lyrics;
  settings: Settings;
  primary: number;
  positionMs: number;
  playing: boolean;
  following: boolean;
  compact: boolean;
  captions: boolean;
};

// Record measurements only. Filter strings can contain arbitrary URLs.
function blurPx(filter: string) {
  return Number(filter?.match(/\bblur\(([\d.]+)px\)/)?.[1] ?? 0);
}

function sample(scroll: HTMLElement, lines: (HTMLElement | null)[], state: Snapshot) {
  const view = scroll.ownerDocument.defaultView;
  if (!view || !scroll.isConnected || !scroll.clientHeight) return;
  const { lyrics, settings, primary } = state;
  const viewport = scroll.getBoundingClientRect();
  const middle = (viewport.top + viewport.bottom) / 2;
  let nearest = Infinity;
  let visible = 0, blurred = 0, active = 0;
  const details: DiagnosticFields = {};
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line) continue;
    const rect = line.getBoundingClientRect();
    if (!rect.height || rect.bottom <= viewport.top || rect.top >= viewport.bottom) continue;
    const style = view.getComputedStyle(line);
    const blur = blurPx(style.filter);
    const highlighted = line.classList.contains("active");
    visible++;
    if (blur > 0) blurred++;
    if (highlighted) active++;
    const distance = Math.abs((rect.top + rect.bottom) / 2 - middle);
    if (distance >= nearest) continue;
    nearest = distance;
    const main = line.querySelector(".lyric-main");
    Object.assign(details, {
      centerIndex: index, centerActive: highlighted, centerHovered: line.matches(":hover"),
      centerStartMs: lyrics.lines[index]?.start_ms, centerEndMs: lyrics.lines[index]?.end_ms,
      centerInlineBlurPx: parseFloat(line.style.getPropertyValue("--blur")),
      centerCssBlurPx: parseFloat(style.getPropertyValue("--blur")),
      centerFilterPx: blur, centerOpacity: Number(style.opacity),
      centerTextFilterPx: main ? blurPx(view.getComputedStyle(main).filter) : undefined,
    });
  }
  // Follow the shadow host into Spotify's themed page as well.
  let ancestorBlur = 0, overlayBlur = 0;
  const x = (viewport.left + viewport.right) / 2;
  let target: Element = scroll;
  let node: Element | null = scroll;
  while (node) {
    ancestorBlur = Math.max(ancestorBlur, blurPx(view.getComputedStyle(node).filter));
    if (node.parentElement) {
      node = node.parentElement;
      continue;
    }
    // Hit testing finds interactive overlays, but skips pointer-events: none.
    const root: Document | ShadowRoot = node.getRootNode() as Document | ShadowRoot;
    for (const hit of root.elementsFromPoint?.(x, middle) ?? []) {
      if (target.contains(hit) || hit.contains(target)) break;
      overlayBlur = Math.max(overlayBlur, blurPx(view.getComputedStyle(hit).backdropFilter));
    }
    if (!("host" in root)) break;
    target = node = root.host;
  }
  const focus = lines[primary];
  logDiagnostic("lyrics", "lyric-blur", {
    ...details, visible, blurred, active, ancestorBlurPx: ancestorBlur, overlayBackdropPx: overlayBlur,
    primary, primaryFilterPx: focus ? blurPx(view.getComputedStyle(focus).filter) : undefined,
    positionMs: Math.round(state.positionMs), playing: state.playing, following: state.following,
    compact: state.compact, captions: state.captions, scrollTop: Math.round(scroll.scrollTop),
    lineCount: lyrics.lines.length, synced: lyrics.synced, staticDisplay: !!scroll.closest(".static-lyrics"),
    appleMusic: lyrics.source.startsWith("Apple Music"), estimatedLines: !!lyrics.estimated_lines,
    estimatedWords: !!lyrics.estimated_words, experimentalWordSync: settings.experimental_word_sync,
    highlighter: settings.lyrics_highlighter, reduceMotion: settings.reduce_motion,
    preset: presetOf(settings.lyrics_animator), blurStrength: animatorValues(settings.lyrics_animator).blurStrength,
  });
}

export function useBlurDiagnostics(scroll: RefObject<HTMLDivElement | null>, lines: RefObject<(HTMLElement | null)[]>, state: Snapshot) {
  const enabled = useSyncExternalStore(subscribeDiagnosticLogging, diagnosticLoggingEnabled);
  const latest = useRef(state);
  latest.current = state;
  useEffect(() => {
    const container = scroll.current;
    const view = container?.ownerDocument.defaultView;
    if (!enabled || !container || !view) return;
    const capture = () => {
      if (diagnosticLoggingEnabled()) sample(container, lines.current, latest.current);
    };
    const first = view.setTimeout(capture, 350);
    const interval = view.setInterval(capture, 2000);
    return () => {
      view.clearTimeout(first);
      view.clearInterval(interval);
    };
  }, [enabled, scroll, lines, state.lyrics.synced, state.lyrics.estimated_lines, state.lyrics.estimated_words]);
}
