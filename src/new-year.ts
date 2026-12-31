import { listen, onVisibilityChange } from "./listen";
import { createChangeListeners } from "./change-listeners";
import { useEffect, useState, useSyncExternalStore } from "react";
import { countdownSpan, knownCalendar, localGimmickTime, type SongGimmicks } from "./lyssna-gimmicks";
import { cachedLyssnaProfile, lyssnaSessionIdentity, subscribeLyssnaAccount } from "./lyssna-account";
import { readSeasonalCalendar, seasonalRefreshTime } from "./lyssna-provider";
import { resetSeasonalZone } from "./seasonal-clock";
import type { Settings } from "./settings";

const { subscribe, notify } = createChangeListeners();
type Preview = "snow" | "countdown" | "hour" | "half" | "midnight" | "fireworks";
let preview: { mode: Preview; midnight: number; utc?: number } | undefined;
const getPreview = () => preview;
let stopWatching: (() => void) | undefined;

function setPreview(mode?: Preview, lead = 12_000) {
  stopWatching?.();
  stopWatching = undefined;
  const now = new Date();
  if (!mode) preview = undefined;
  else if (mode === "snow") preview = { mode, midnight: 0 };
  else if (mode === "countdown") preview = { mode, midnight: now.setHours(24, 0, 0, 0) };
  else if (mode === "hour" || mode === "half") {
    // Simulate a UTC listener just before Tokyo or Adelaide reaches midnight.
    const utc = now.getTime() + lead + (mode === "hour" ? 9 : 10.5) * 3_600_000;
    preview = { mode, midnight: utc, utc };
  } else preview = { mode, midnight: now.getTime() + (mode === "midnight" ? lead : 0) };
  notify();
}

export function previewSeason(mode?: Preview) {
  const session = lyssnaSessionIdentity();
  if (!session || cachedLyssnaProfile()?.role !== "admin") return;
  setPreview(mode);
  if (mode) stopWatching = subscribeLyssnaAccount(() => {
    if (lyssnaSessionIdentity() !== session || cachedLyssnaProfile()?.role !== "admin") setPreview();
  });
}

export function previewNewYear(mode: boolean | "hour" | "half" | "midnight" = true) {
  if (mode === true) setPreview("countdown");
  else if (mode === false) setPreview();
  else if (mode === "hour" || mode === "half") setPreview(mode, 5000);
  else if (mode === "midnight") setPreview(mode);
  else throw new Error('Use true, "hour", "half", "midnight" or false.');
  return preview ? "Simulated midnight at " + new Date(preview.midnight).toLocaleString() : "Using API calendar";
}

const winterListeners = new Set<(trackId: string, fits: boolean | null) => void>();

export function applyWinterStatus(trackId: string, fits: boolean | null) {
  winterListeners.forEach(listener => listener(trackId, fits));
}

/** A sleeping system can cross an event boundary while the browser timer
 * stands still. Recheck the clock independently of calendar cache hits. */
function useSeasonWindow(view: Window, from?: number, until?: number) {
  const [revision, refresh] = useState(0);
  const now = Date.now();
  const active = from !== undefined && until !== undefined && from <= now && now < until;
  const edge = active ? until : from !== undefined && now < from ? from : undefined;
  useEffect(() => {
    if (from === undefined || until === undefined) return;
    let timer = 0;
    function check() {
      view.clearTimeout(timer);
      if (view.document.hidden) return;
      resetSeasonalZone();
      refresh(n => n + 1);
    }
    if (edge !== undefined && !view.document.hidden) {
      const left = edge - Date.now();
      // Bound the delay after a clock change even if Spotify never loses focus.
      timer = view.setTimeout(check, Math.max(0, Math.min(left, left <= 86_400_000 ? 60_000 : 3_600_000)));
    }
    const stopVisibility = onVisibilityChange(check, view.document);
    const stopFocus = listen(view, "focus", check);
    return () => {
      view.clearTimeout(timer);
      stopVisibility();
      stopFocus();
    };
  }, [view, from, until, edge, revision]);
  return active;
}

export function useWinter(view: Window, enabled: boolean, settings: Settings, trackId?: string, song?: SongGimmicks["winter"]) {
  const { lyrics_snow_all: allSongs, seasonal_utc_offset: offset } = settings;
  const simulated = useSyncExternalStore(subscribe, getPreview);
  // Keep the confirmed change for this play even if a lyrics cache still has the old flag.
  const [saved, setSaved] = useState<{ trackId: string; fits: boolean }>();
  useEffect(() => {
    setSaved(undefined);
    const update = (id: string, fits: boolean | null) => {
      if (id === trackId) setSaved(fits === null ? undefined : { trackId: id, fits });
    };
    winterListeners.add(update);
    return () => { winterListeners.delete(update); };
  }, [trackId]);
  const fits = saved && saved.trackId === trackId ? saved.fits : song?.fits;
  const calendar = useSeasonalCalendar(view, enabled && (allSongs || !!fits) && !song);
  const winter = song ?? calendar?.winter;
  const applies = enabled && (allSongs || fits) && winter;
  const active = useSeasonWindow(view, applies ? localGimmickTime(applies.starts, offset) : undefined,
    applies ? localGimmickTime(applies.ends, offset) : undefined);
  return enabled && (simulated?.mode === "snow" || active);
}

function useSeasonalCalendar(view: Window, enabled: boolean) {
  const [calendar, setCalendar] = useState(knownCalendar);
  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    let disposed = false;
    async function refresh() {
      view.clearTimeout(timer);
      if (view.document.hidden) return;
      const events = await readSeasonalCalendar();
      if (disposed || view.document.hidden) return;
      setCalendar(events);
      view.clearTimeout(timer);
      timer = view.setTimeout(refresh, Math.max(1000, seasonalRefreshTime() - Date.now()));
    }
    void refresh();
    const stopVisibility = onVisibilityChange(refresh, view.document);
    return () => {
      disposed = true;
      view.clearTimeout(timer);
      stopVisibility();
    };
  }, [view, enabled]);
  return enabled ? calendar : undefined;
}

export function useNewYear(view: Window, enabled: boolean, offset?: number) {
  const simulated = useSyncExternalStore(subscribe, getPreview);
  const event = useSeasonalCalendar(view, enabled && !simulated)?.new_year;
  const span = countdownSpan(event, offset);
  const active = useSeasonWindow(view, span?.from, span?.until);
  if (simulated) {
    const { midnight, mode: preview } = simulated;
    const year = new Date(midnight - 1).getFullYear() + 1;
    const utc = simulated.utc ?? (midnight ? midnight - new Date(year, 0, 1).getTimezoneOffset() * 60_000 : 0);
    return { midnight, year, utc, preview };
  }
  const utc = active && span ? span.utc : 0;
  return { midnight: active && span ? span.midnight : 0, year: new Date(utc).getUTCFullYear(), utc, preview: undefined };
}
