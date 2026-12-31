import { listen, onVisibilityChange } from "./listen";
import { createChangeListeners, noSnapshot, noSubscription } from "./change-listeners";
import { useEffect, useState, useSyncExternalStore } from "react";
import { countdownSpan, knownCalendar, localGimmickTime, subscribeCalendar, type SongGimmicks } from "./lyssna-gimmicks";
import { lyssnaInstallReady } from "./lyssna-api";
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
    function wait() {
      if (edge === undefined || view.document.hidden) return;
      const left = edge - Date.now();
      if (left <= 0) return check();
      // A resumed Linux timer can still have time left after midnight.
      // Check the wall clock in steps without rerendering on each step.
      timer = view.setTimeout(wait, Math.min(left, left <= 86_400_000 ? 60_000 : 3_600_000));
    }
    wait();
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
  const calendar = useSyncExternalStore(enabled ? subscribeCalendar : noSubscription, enabled ? knownCalendar : noSnapshot);
  useEffect(() => {
    if (!enabled) return;
    let timer = 0;
    let disposed = false;
    async function refresh(reconnected = false) {
      view.clearTimeout(timer);
      if (view.document.hidden) return;
      await readSeasonalCalendar(reconnected);
      if (disposed || view.document.hidden) return;
      view.clearTimeout(timer);
      timer = view.setTimeout(refresh, Math.max(1000, seasonalRefreshTime() - Date.now()));
    }
    void refresh();
    const reconnect = () => void refresh(true);
    const stopVisibility = onVisibilityChange(reconnect, view.document);
    const stopOnline = listen(view, "online", reconnect);
    const stopInstall = listen(window, lyssnaInstallReady, reconnect);
    return () => {
      disposed = true;
      view.clearTimeout(timer);
      stopVisibility();
      stopOnline();
      stopInstall();
    };
  }, [view, enabled]);
  return calendar;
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
