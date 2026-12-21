import { useEffect, useState, useSyncExternalStore } from "react";
import { localGimmickTime } from "./lyssna-gimmicks";
import { cachedLyssnaProfile, lyssnaSessionIdentity, subscribeLyssnaAccount } from "./lyssna-account";
import { readNewYearCalendar, newYearRefreshTime } from "./lyssna-provider";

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

export function useNewYear(view: Window, enabled = true) {
  const simulated = useSyncExternalStore(subscribe, () => preview);
  const [midnight, setMidnight] = useState(0);
  useEffect(() => {
    if (!enabled || simulated) return;
    let timer = 0;
    let disposed = false;
    async function refresh() {
      view.clearTimeout(timer);
      if (view.document.hidden) return;
      const event = (await readNewYearCalendar())?.new_year;
      if (disposed || view.document.hidden) return;
      setMidnight(event?.active && event.fits && event.countdown_to ? localGimmickTime(event.countdown_to) : 0);
      view.clearTimeout(timer);
      timer = view.setTimeout(refresh, Math.max(1000, newYearRefreshTime() - Date.now()));
    }
    void refresh();
    view.document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      view.clearTimeout(timer);
      view.document.removeEventListener("visibilitychange", refresh);
    };
  }, [view, enabled, simulated]);
  const target = simulated?.midnight ?? (enabled ? midnight : 0);
  const year = simulated ? new Date(target - 1).getFullYear() + 1 : new Date(target).getFullYear();
  const utc = simulated?.utc ?? (target ? target - new Date(year, 0, 1).getTimezoneOffset() * 60_000 : 0);
  return { midnight: target, year, utc, preview: simulated?.mode };
}
