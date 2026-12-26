import { readLocal, removeLocal, writeLocalJson } from "./local-storage";
import { useSyncExternalStore } from "react";
import { applyPreferences, cloudDefaults, localPreferences, preparePatch, supportedPreferences } from "./cloud-preferences";
import { cachedLyssnaProfile, lyssnaAccountRequest, lyssnaNeedsSyncAccess, lyssnaSessionIdentity, readLyssnaProfile, subscribeLyssnaAccount } from "./lyssna-account";
import { readActAs, subscribeActAs } from "./lyssna-act-as";
import { lyssnaResponseError } from "./lyssna-api";
import { watchLyssnaEvents } from "./lyssna-events";
import { isRecord, type SettingsRecord } from "./lyssna/transfer-format";
import { settingsEvent } from "./settings";
import { creatorPreferenceEvent } from "./creator/preference-event";

const storage = "lyssna-lyrics.cloud-settings.v1";
const refresh = "lyssna-lyrics:sync-now";
type Pairing = { account: string; baseline?: SettingsRecord; rev?: number; retained?: SettingsRecord };

// Each sync rechecks the account several times. Reuse the read-only
// baseline while storage matches, without retaining a library of offsets.
let lastPairing: WeakRef<{ raw: string; saved: Pairing }> | undefined;
function pairing(): Pairing | undefined {
  try {
    const raw = readLocal(storage);
    if (!raw) return;
    const cached = lastPairing?.deref();
    if (cached?.raw === raw) return cached.saved;
    const saved = JSON.parse(raw);
    if (typeof saved?.account === "string") {
      lastPairing = new WeakRef({ raw, saved });
      return saved;
    }
  } catch { /* A damaged pairing requires a new opt-in. */ }
}

const listeners = new Set<() => void>();
function subscribe(update: () => void) {
  listeners.add(update);
  return () => { listeners.delete(update); };
}
type Source = "device" | "cloud";
type Choose = (source: Source) => void;
let status = { account: pairing()?.account, message: "", busy: false, needsAccess: false, choose: undefined as Choose | undefined };
function report(message: string, busy = false, needsAccess = false, choose?: Choose) {
  status = { account: pairing()?.account, message, busy, needsAccess, choose };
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
  if (enabled) writeLocalJson(storage, { account });
  else removeLocal(storage);
  syncNow();
}

// Imported maps may contain "__proto__" as an ordinary preference key.
function setPreference(target: SettingsRecord, key: string, value: unknown) {
  if (key in target) Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
  else target[key] = value;
}

// JSON Merge Patch, including individual key bindings and song offsets.
function changes(before: SettingsRecord, now: SettingsRecord, existing?: SettingsRecord): SettingsRecord {
  const patch: SettingsRecord = {};

  function compare(key: string, a: unknown, b: unknown) {
    if (a === b) return;
    if (isRecord(b) || (isRecord(a) && b === undefined)) {
      const remote = existing?.[key];
      const nested = changes(isRecord(a) ? a : {}, isRecord(b) ? b : {}, isRecord(remote) ? remote : undefined);
      if (Object.keys(nested).length) setPreference(patch, key, nested);
    } else if ((!existing || !Object.hasOwn(existing, key)) &&
               (a === undefined || b === undefined || JSON.stringify(a) !== JSON.stringify(b))) {
      setPreference(patch, key, b ?? null);
    }
  }

  // Preserve baseline order, then append new keys. Song libraries can have
  // thousands of unchanged offsets, so avoid building a union of both maps.
  for (const key of Object.keys(before)) {
    compare(key, before[key], Object.hasOwn(now, key) ? now[key] : undefined);
  }
  for (const key of Object.keys(now)) {
    if (!Object.hasOwn(before, key)) compare(key, undefined, now[key]);
  }
  return patch;
}

// After deletion, a later edit recreates just one setting. Preserve the other local
// preferences until the server has a value for them again.
function keepLocal(cloud: SettingsRecord, retained: SettingsRecord) {
  for (const [key, value] of Object.entries(retained)) {
    if (!Object.hasOwn(cloud, key)) {
      setPreference(cloud, key, value);
      continue;
    }
    const remote = cloud[key];
    if (isRecord(value) && isRecord(remote)) {
      keepLocal(remote, value);
      if (Object.keys(value).length) continue;
    }
    delete retained[key];
  }
}

class SyncAccessRequired extends Error {}

async function request(account: string, patch?: SettingsRecord) {
  const response = await lyssnaAccountRequest("/v1/me/settings", patch, patch ? "PATCH" : undefined, account, true);
  if (!response) throw new Error("Couldn't reach Lyssna. Sync will retry.");
  if (response.status === 403 && (await response.clone().json().catch(() => null))?.error === "insufficient_scope") {
    throw new SyncAccessRequired();
  }
  if (!response.ok) throw await lyssnaResponseError(response, "sync settings");
  const data = await response.json();
  if (!isRecord(data?.settings) || !Number.isSafeInteger(data.rev)) throw new Error("Invalid settings response.");
  return { settings: data.settings, rev: data.rev as number };
}

export function startCloudSettings() {
  let generation = 0;
  let running = false;
  let queued = false;
  let applying = false;
  let timer: number | undefined;
  let stopEvents: (() => void) | undefined;
  let incoming: number | undefined;
  let force = false;

  function schedule() {
    if (applying || !status.account || status.needsAccess || status.choose) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(run, 800);
  }

  async function run(choice?: { source: Source; rev: number }) {
    if (status.choose && !choice) return;
    if (running) { queued = true; return; }
    const saved = pairing();
    const session = lyssnaSessionIdentity();
    if (!saved || !session || readActAs()) return;
    const { account, baseline } = saved;
    const current = generation;
    const active = () => current === generation && session === lyssnaSessionIdentity() &&
      cachedLyssnaProfile()?.id === account && !readActAs() && pairing()?.account === account;
    running = true;
    try {
      const profile = cachedLyssnaProfile() ?? await readLyssnaProfile();
      if (current === generation && profile?.id && profile.id !== account) {
        // A different signed-in user must never contribute edits to the previous account.
        removeLocal(storage);
        report("");
        return;
      }
      if (!active() || profile?.id !== account) return;
      if (lyssnaNeedsSyncAccess()) throw new SyncAccessRequired();
      if (!baseline || saved.rev === undefined) report("Checking cloud settings...", true);
      const remote = baseline && saved.rev !== undefined ? undefined : await request(account);
      if (!active()) return;
      if (choice && remote?.rev === 0) {
        writeLocalJson(storage, { account, baseline: localPreferences(), rev: 0 });
        restart();
        return;
      }
      if (!baseline && remote && remote.rev !== 0 && choice?.rev !== remote.rev) {
        const message = choice ? "Cloud settings changed. Choose again." : "Cloud settings are available.";
        report(message, false, false, source => {
          if (active()) void run({ source, rev: remote.rev });
        });
        return;
      }
      stopEvents ??= watchLyssnaEvents("/v1/me/sync/events", (event, data) => {
        if (!active() || !isRecord(data)) return;
        const rev = event === "state" ? data.settings_rev : event === "settings" ? data.rev : undefined;
        if (typeof rev !== "number" || !Number.isSafeInteger(rev) || rev < 0) return;
        incoming = rev;
        // A PATCH may still be in flight when its own event arrives.
        if (running || rev !== pairing()?.rev) void run();
        else report("Synced at " + new Date().toLocaleTimeString() + ".");
      });
      const snapshot = localPreferences();
      const replace = choice?.source === "device";
      const before = replace && remote ? supportedPreferences(remote.settings) : baseline ?? cloudDefaults;
      const patch = choice?.source === "cloud" ? {} : changes(before, snapshot);
      // Upgrade the first Canary's baseline, which recorded these presets without uploading them.
      if (baseline && remote && remote.rev && isRecord(snapshot.lyrics_animator) &&
          (!isRecord(remote.settings.lyrics_animator) || !remote.settings.lyrics_animator.preset)) {
        const { preset } = snapshot.lyrics_animator;
        if (preset === "AppleStyle" || preset === "Bouncy") {
          patch.lyrics_animator = { ...(isRecord(patch.lyrics_animator) ? patch.lyrics_animator : {}), preset };
        }
      }
      preparePatch(patch, before, replace);
      const upload = Object.keys(patch).length > 0;
      if (!upload && !remote && !force) {
        if (incoming === undefined || incoming === saved.rev) return;
        if (incoming === 0) {
          writeLocalJson(storage, { ...saved, rev: 0 });
          report("Cloud settings cleared. Local settings kept.");
          return;
        }
      }
      report("Syncing...", true);
      incoming = undefined;
      force = false;
      const cloud = upload ? await request(account, patch) : remote ?? await request(account);
      if (!active()) return;

      // If a control changed in flight, keep the newer local state and send just its delta next.
      if (Object.keys(changes(snapshot, localPreferences())).length) {
        writeLocalJson(storage, { ...saved, baseline: snapshot });
        force = true;
        queued = true;
        return;
      }
      applying = true;
      const previous = saved.rev === 0 && baseline ? changes(cloudDefaults, baseline) : saved.retained;
      const retained = previous && changes({}, previous, patch);
      if (cloud.rev !== 0) {
        if (retained) keepLocal(cloud.settings, retained);
        applyPreferences(cloud.settings);
      }
      writeLocalJson(storage, { account, baseline: localPreferences(), rev: cloud.rev, retained });
      report("Synced at " + new Date().toLocaleTimeString() + ".");
    } catch (error) {
      if (current === generation) {
        if (error instanceof SyncAccessRequired) {
          stopEvents?.();
          stopEvents = undefined;
          window.clearTimeout(timer);
          report("Approve sync with your current Lyssna account. Your local settings are safe.", false, true);
          return;
        }
        report(error instanceof Error ? error.message : "Sync failed. Will retry.");
        force = true;
        window.clearTimeout(timer);
        timer = window.setTimeout(run, 60_000);
      }
    } finally {
      applying = false;
      running = false;
      if (queued) { queued = false; schedule(); }
    }
  }

  function restart() {
    generation++;
    stopEvents?.();
    stopEvents = undefined;
    incoming = undefined;
    force = false;
    window.clearTimeout(timer);
    report(readActAs() ? "Paused while acting as another user." : "");
    if (status.account) void run();
  }
  function manual() {
    if (pairing()?.account !== status.account) return restart();
    force = true;
    void run();
  }
  const stopAccount = subscribeLyssnaAccount(restart);
  const stopActAs = subscribeActAs(restart);
  window.addEventListener(settingsEvent, schedule);
  window.addEventListener(creatorPreferenceEvent, schedule);
  window.addEventListener(refresh, manual);
  window.addEventListener("online", restart);
  restart();
  return () => {
    generation++;
    queued = false;
    stopAccount();
    stopActAs();
    window.clearTimeout(timer);
    stopEvents?.();
    window.removeEventListener(settingsEvent, schedule);
    window.removeEventListener(creatorPreferenceEvent, schedule);
    window.removeEventListener(refresh, manual);
    window.removeEventListener("online", restart);
  };
}
