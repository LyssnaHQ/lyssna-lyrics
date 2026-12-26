import { removeLocal } from "./local-storage";
import { resetEnhancementPreferences } from "./enhancements/config";
import { shortcutKey } from "./creator/creator-shortcuts";
import { automationKey, automationStartKey, creatorAutomations } from "./creator/automations";
import { pitchScaleKey, volumeScaleKey } from "./creator/spectrum-display";
import { timingAssistanceKey } from "./creator/timing-assistance";
import { autoDetectBpmKey } from "./creator/ttml-timing-view";
import { creatorRomanizationKey } from "./creator/romanization-view";
import { defaults, readSettings, saveSettings } from "./settings";

export type SettingsReset = "settings" | "data";
const pendingKey = "lyssna-lyrics.pending-reset";

const preferenceKeys = new Set([
  "lyssna-lyrics.cloud-settings.v1",
  "lyssna-lyrics.settings-place",
  "lyssna-lyrics.v1.now-playing-mode",
  "lyssna-lyrics.v1.view-session",
  "lyssna-lyrics.review-sidebar-open",
  "lyssna-lyrics.review-sidebar-width",
  "lyssna-lyrics.review-tab",
  "lyssna-lyrics.whats-new-sidebar-open",
  "lyssna-lyrics.whats-new-tab",
  "lyssna.ttml-author",
  automationStartKey,
  ...creatorAutomations.map(([key]) => automationKey(key)),
  "lyssna.ttml-auto-split-new-drafts",
  "lyssna.ttml-suggest-duet",
  "lyssna.ttml-duet-primary-share",
  autoDetectBpmKey,
  creatorRomanizationKey,
  shortcutKey,
  pitchScaleKey,
  volumeScaleKey,
  "lyssna.ttml-classic-tabs",
  "lyssna.ttml-keys",
  "lyssna.ttml-offset",
  "lyssna.ttml-pitch-gain",
  "lyssna.ttml-predict-after-pause",
  "lyssna.ttml-recording-export",
  "lyssna.ttml-replay-on-double-click",
  "lyssna.ttml-replace-options",
  "lyssna.ttml-show-fix-ing-splits",
  "lyssna.ttml-show-preview",
  "lyssna.ttml-spectrogram",
  "lyssna.ttml-spectrum-centered",
  "lyssna.ttml-spectrum-color-stops",
  "lyssna.ttml-spectrum-division",
  "lyssna.ttml-spectrum-every-line",
  "lyssna.ttml-spectrum-follow",
  "lyssna.ttml-spectrum-gain",
  "lyssna.ttml-spectrum-height",
  "lyssna.ttml-spectrum-palette",
  "lyssna.ttml-spectrum-snap",
  "lyssna.ttml-spectrum-voice",
  "lyssna.ttml-spectrum-zoom",
  "lyssna.ttml-split-options",
  "lyssna.ttml-splits",
  "lyssna.ttml-sync-roman",
  timingAssistanceKey,
  "lyssna.ttml-timing-view",
  "lyssna.ttml-word-roman",
]);

const loaderKeys = new Set(["lyssna-lyrics.v1.channel", "lyssna-lyrics.v1.hidden-build"]);
const databases = [
  "lyssna-lyrics-account", "lyssna-lyrics-local", "lyssna-motion-artwork", "lyssna-review", "lyssna-wrapped",
  "lyssna-export-recovery", "lyssna-ttml-recorded-audio", "lyssna-ttml-saves", "lyssna-ttml-live-spectrum",
  "lyssna-ttml-live-spectrum-hd", "lyssna-ttml-live-spectrum-detail",
];

export function queueSettingsReset(reset: SettingsReset) {
  sessionStorage.setItem(pendingKey, reset);
  try { window.location.reload(); }
  catch (error) {
    sessionStorage.removeItem(pendingKey);
    throw error;
  }
}

export function takeSettingsReset(): SettingsReset | undefined {
  try {
    const reset = sessionStorage.getItem(pendingKey);
    if (reset === "settings" || reset === "data") {
      sessionStorage.removeItem(pendingKey);
      return reset;
    }
  } catch { /* Settings can still open if session storage is unavailable. */ }
}

function clearDatabase(name: string) {
  // Clear the stores in one transaction. Other Spotify windows may have the database open.
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(name);
    let absent = false;
    let blocked = false;
    request.onupgradeneeded = (event) => {
      absent = event.oldVersion === 0;
      if (absent) request.transaction?.abort();
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error(`Could not open ${name}.`));
    };
    request.onerror = () => absent ? resolve() : reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const stores = Array.from(db.objectStoreNames);
        if (blocked || !stores.length) { resolve(); return; }
        const transaction = db.transaction(stores, "readwrite");
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error);
        for (const store of stores) transaction.objectStore(store).clear();
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

function resetLocalPreferences(allData: boolean) {
  const saved = allData ? undefined : readSettings().lyrics_animator.saved;
  // Removing a key can change the order of the remaining storage entries.
  const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
  for (const key of keys) {
    if (key && (allData
      ? !loaderKeys.has(key) && (key.startsWith("lyssna-lyrics.") || key.startsWith("lyssna.ttml-"))
      : preferenceKeys.has(key) || key.startsWith("lyssna-lyrics.clipboard.") || key.startsWith("lyssna-lyrics.song-source.") ||
        key.startsWith("lyssna-lyrics.sidebar."))) removeLocal(key);
  }
  // Leave playback recovery markers for the startup code to restore Spotify's controls.
  sessionStorage.removeItem("lyssna-lyrics.v1.active-view");
  saveSettings({ ...defaults, lyrics_animator: saved ? { saved } : defaults.lyrics_animator }, true);
}

export async function applySettingsReset(reset: SettingsReset) {
  const allData = reset === "data";
  const tasks: Array<() => unknown> = [
    () => resetLocalPreferences(allData),
    () => resetEnhancementPreferences(allData),
  ];
  if (allData) {
    tasks.push(
      ...databases.map(name => () => clearDatabase(name)),
      () => globalThis.caches?.delete("lyssna-lyrics.api-curated"),
      () => globalThis.caches?.delete("lyssna-dj-voice-v1"),
    );
  }
  // Finish independent cleanup even if one storage backend fails.
  const results = await Promise.allSettled(tasks.map(async task => task()));
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
  }
}
