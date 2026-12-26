import { useSyncExternalStore } from "react";
import { readSettings, settingsEvent, type Settings } from "./settings";

// All mounted surfaces share one normalized snapshot per settings event.
let current: Settings | undefined;
const listeners = new Set<() => void>();

function snapshot() {
  return current ??= readSettings();
}

function refresh() {
  current = readSettings();
  for (const notify of listeners) notify();
}

function subscribe(notify: () => void) {
  if (!listeners.size) {
    window.addEventListener(settingsEvent, refresh);
    // Catch a change between the first render and subscription.
    current = readSettings();
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      window.removeEventListener(settingsEvent, refresh);
      current = undefined;
    }
  };
}

export function useLiveSettings() {
  return useSyncExternalStore(subscribe, snapshot);
}
