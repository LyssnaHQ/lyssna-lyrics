import { useEffect, useState, useSyncExternalStore } from "react";
import { localGimmickTime } from "./lyssna-gimmicks";
import { readNewYearCalendar, newYearRefreshTime } from "./lyssna-provider";

const listeners = new Set<() => void>();
let preview = 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function previewNewYear(mode: boolean | "hour" | "midnight" = true) {
  const now = new Date();
  if (mode === false) preview = 0;
  else if (mode === true) preview = now.setHours(24, 0, 0, 0);
  else if (mode === "hour") preview = now.getTime() + 3_605_000;
  else if (mode === "midnight") preview = now.getTime() + 10_000;
  else throw new Error('Use true, "hour", "midnight" or false.');
  listeners.forEach(listener => listener());
  return preview ? "Simulated midnight at " + new Date(preview).toLocaleString() : "Using API calendar";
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
  return { midnight: simulated || (enabled ? midnight : 0), previewing: !!simulated };
}
