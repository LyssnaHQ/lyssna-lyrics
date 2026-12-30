import { useEffect, useState, useSyncExternalStore } from "react";
import { countdownSpan, knownCalendar, localGimmickTime, type SongGimmicks } from "./lyssna-gimmicks";
import { cachedLyssnaProfile, lyssnaSessionIdentity, subscribeLyssnaAccount } from "./lyssna-account";
import { readSeasonalCalendar, seasonalRefreshTime } from "./lyssna-provider";

const listeners = new Set<() => void>();
type Preview = "snow" | "countdown" | "hour" | "half" | "midnight" | "fireworks";
let preview: { mode: Preview; midnight: number; utc?: number } | undefined;
let stopWatching: (() => void) | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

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
  listeners.forEach(listener => listener());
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

export function useWinter(view: Window, enabled: boolean, allSongs: boolean, trackId?: string, song?: SongGimmicks["winter"]) {
  const simulated = useSyncExternalStore(subscribe, () => preview);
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
  const [revision, refresh] = useState(0);
  const winter = song ?? calendar?.winter;
  const applies = enabled && winter && (allSongs || fits);
  const start = applies ? localGimmickTime(winter.starts) : NaN;
  const end = applies ? localGimmickTime(winter.ends) : NaN;
  const now = Date.now();
  const edge = now < start ? start : now < end ? end : undefined;
  useEffect(() => {
    if (!edge) return;
    const timer = view.setTimeout(() => refresh(n => n + 1), Math.max(0, Math.min(86_400_000, edge - Date.now())));
    return () => view.clearTimeout(timer);
  }, [view, edge, revision]);
  return enabled && (simulated?.mode === "snow" || (start <= now && now < end));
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
    view.document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      view.clearTimeout(timer);
      view.document.removeEventListener("visibilitychange", refresh);
    };
  }, [view, enabled]);
  return enabled ? calendar : undefined;
}

export function useNewYear(view: Window, enabled = true) {
  const simulated = useSyncExternalStore(subscribe, () => preview);
  const event = useSeasonalCalendar(view, enabled && !simulated)?.new_year;
  const [, update] = useState(0);
  const countdown = event?.fits ? event.countdown_to : undefined;
  const { from, until } = event && countdown ? countdownSpan(event.ends, localGimmickTime(countdown)) : { from: NaN, until: NaN };
  const now = Date.now();
  const on = from <= now && now < until;
  const edge = now < from ? from : on ? until : undefined;
  useEffect(() => {
    if (!edge) return;
    let timer = 0;
    // Long waits go in steps: timers cap out, and stand still during sleep.
    function wait() {
      const left = edge! - Date.now();
      if (left <= 0) update(n => n + 1);
      else timer = view.setTimeout(wait, Math.min(left, 3_600_000));
    }
    wait();
    return () => view.clearTimeout(timer);
  }, [view, edge]);
  const target = simulated?.midnight ?? (on && countdown ? localGimmickTime(countdown) : 0);
  const year = simulated ? new Date(target - 1).getFullYear() + 1 : new Date(target).getFullYear();
  const utc = simulated?.utc ?? (target ? target - new Date(year, 0, 1).getTimezoneOffset() * 60_000 : 0);
  return { midnight: target, year, utc, preview: simulated?.mode };
}
