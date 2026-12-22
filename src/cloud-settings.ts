import { useSyncExternalStore } from "react";
import { applyPreferences, cloudDefaults, localPreferences, preparePatch } from "./cloud-preferences";
import { cachedLyssnaProfile, lyssnaAccountRequest, lyssnaSessionIdentity, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs, subscribeActAs } from "./lyssna-act-as";
import { lyssnaResponseError } from "./lyssna-api";
import { isRecord, type SettingsRecord } from "./lyssna/transfer-format";
import { settingsEvent } from "./settings";
import { creatorPreferenceEvent } from "./creator/preference-event";

const storage = "lyssna-lyrics.cloud-settings.v1";
const refresh = "lyssna-lyrics:sync-now";
type Pairing = { account: string; baseline?: SettingsRecord };
function pairing(): Pairing | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(storage) ?? "null");
    if (typeof saved?.account === "string") return saved;
  } catch { /* A damaged pairing requires a new opt-in. */ }
}

const listeners = new Set<() => void>();
function subscribe(update: () => void) {
  listeners.add(update);
  return () => { listeners.delete(update); };
}
let status = { account: pairing()?.account, message: "", busy: false };
function report(message: string, busy = false) {
  status = { account: pairing()?.account, message, busy };
  listeners.forEach(update => update());
}
export function useCloudSettings() {
  return useSyncExternalStore(subscribe, () => status);
}
export function syncNow() {
  window.dispatchEvent(new Event(refresh));
}
export function setCloudSettings(account: string, enabled: boolean) {
  if (account !== cachedLyssnaProfile()?.id || readActAs()) return;
  if (enabled) localStorage.setItem(storage, JSON.stringify({ account }));
  else localStorage.removeItem(storage);
  syncNow();
}

// JSON Merge Patch. During setup only fill gaps, including inside keymaps and song offsets.
function changes(before: SettingsRecord, now: SettingsRecord, existing?: SettingsRecord): SettingsRecord {
  const entries: [string, unknown][] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(now)])) {
    const a = Object.hasOwn(before, key) ? before[key] : undefined;
    const b = Object.hasOwn(now, key) ? now[key] : undefined;
    if (isRecord(b) || (isRecord(a) && b === undefined)) {
      const remote = existing?.[key];
      const nested = changes(isRecord(a) ? a : {}, isRecord(b) ? b : {}, isRecord(remote) ? remote : undefined);
      if (Object.keys(nested).length) entries.push([key, nested]);
    } else if ((!existing || !Object.hasOwn(existing, key)) && JSON.stringify(a) !== JSON.stringify(b)) {
      entries.push([key, b ?? null]);
    }
  }
  return Object.fromEntries(entries);
}

async function request(account: string, patch?: SettingsRecord) {
  const response = await lyssnaAccountRequest("/v1/me/settings", patch, patch ? "PATCH" : undefined, account, true);
  if (!response) throw new Error("Couldn't reach Lyssna. Sync will retry.");
  if (!response.ok) throw await lyssnaResponseError(response, "sync settings");
  const data = await response.json();
  if (!isRecord(data?.settings)) throw new Error("Invalid settings response.");
  return data.settings;
}

export function startCloudSettings() {
  let generation = 0;
  let running = false;
  let queued = false;
  let applying = false;
  let timer: number | undefined;
  let lastAttempt = 0;

  function schedule() {
    if (applying || !status.account) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(run, 800);
  }

  async function run() {
    if (running) { queued = true; return; }
    const saved = pairing();
    const session = lyssnaSessionIdentity();
    if (!saved || !session || readActAs()) return;
    const { account, baseline } = saved;
    const current = generation;
    const active = () => current === generation && session === lyssnaSessionIdentity() &&
      cachedLyssnaProfile()?.id === account && !readActAs() && pairing()?.account === account;
    running = true;
    lastAttempt = Date.now();
    try {
      const profile = cachedLyssnaProfile() ?? await readLyssnaProfile();
      if (current === generation && profile?.id && profile.id !== account) {
        // A different signed-in user must never contribute edits to the previous account.
        localStorage.removeItem(storage);
        report("");
        return;
      }
      if (!active() || profile?.id !== account) return;
      report("Syncing...", true);
      const snapshot = localPreferences();
      const remote = baseline ? undefined : await request(account);
      if (!active()) return;
      const patch = changes(baseline ?? cloudDefaults, snapshot, remote);
      preparePatch(patch, baseline ?? cloudDefaults);
      const cloud = Object.keys(patch).length ? await request(account, patch) : remote ?? await request(account);
      if (!active()) return;

      // If a control changed in flight, keep the newer local state and send just its delta next.
      if (Object.keys(changes(snapshot, localPreferences())).length) {
        localStorage.setItem(storage, JSON.stringify({ account, baseline: snapshot }));
        queued = true;
        return;
      }
      applying = true;
      applyPreferences(cloud);
      localStorage.setItem(storage, JSON.stringify({ account, baseline: localPreferences() }));
      report("Synced at " + new Date().toLocaleTimeString() + ".");
    } catch (error) {
      if (current === generation) report(error instanceof Error ? error.message : "Sync failed. Will retry.");
    } finally {
      applying = false;
      running = false;
      if (queued) { queued = false; schedule(); }
    }
  }

  function restart() {
    generation++;
    window.clearTimeout(timer);
    report(readActAs() ? "Paused while acting as another user." : "");
    if (status.account) void run();
  }
  function focus() {
    if (status.account && Date.now() - lastAttempt > 15_000) void run();
  }
  const stopAccount = subscribeLyssnaAccount(restart);
  const stopActAs = subscribeActAs(restart);
  const poll = window.setInterval(focus, 60_000);
  window.addEventListener(settingsEvent, schedule);
  window.addEventListener(creatorPreferenceEvent, schedule);
  window.addEventListener(refresh, restart);
  window.addEventListener("online", restart);
  window.addEventListener("focus", focus);
  restart();
  return () => {
    generation++;
    queued = false;
    stopAccount();
    stopActAs();
    window.clearTimeout(timer);
    window.clearInterval(poll);
    window.removeEventListener(settingsEvent, schedule);
    window.removeEventListener(creatorPreferenceEvent, schedule);
    window.removeEventListener(refresh, restart);
    window.removeEventListener("online", restart);
    window.removeEventListener("focus", focus);
  };
}
