import { clearActAs } from "./lyssna-act-as";
import { logDiagnostic } from "./diagnostics";
import { lyssnaRequest, lyssnaResponseError, lyssnaRetryAt, lyssnaStream, prepareLyssnaInstall } from "./lyssna-api";

const clientId = "01a1f5b3-37b0-7d27-9434-efb756ccd7dd";
const website = "https://lyssna.org";
const redirect = website + "/connect/code";
// Review and moderation routes still check the signed-in account's role.
const scope = "profile submit vote notifications review moderate sync";
const key = "lyssna-lyrics.api.account";
const backupDbName = "lyssna-lyrics-account";
const backupStoreName = "session";
const backupRecordKey = "tokens";
const refreshMarginMs = 60_000;
export const accountChanged = "lyssna-lyrics:account";

type Tokens = { access_token: string; access_expires_at: string; refresh_token: string; refresh_expires_at: string; scope?: string };
export type ReconnectAccount = { id: string; moderate: boolean } | { id: string; sync: true };
export type SignIn = { url: string; verifier: string; state: string; reconnect?: ReconnectAccount };
export type SignInHandoff = {
  url: string;
  verifier: string;
  pollToken: string;
  checkCode: string;
  expiresAt: number;
  interval: number;
};
export type LyssnaProfile = {
  id?: string;
  username: string;
  avatarUrl?: string;
  role?: string;
  reputation?: number;
  tier?: string;
  tierLevel?: number;
  emailVerified?: boolean;
};

let session: Tokens | undefined;
type ProfileSession = { token: string; identity: symbol; profile?: LyssnaProfile; pending?: Promise<LyssnaProfile | undefined> };
let profileSession: ProfileSession | undefined;
let memoryOnly = false;
let backupChecked = false;
let storageMutation = 0;
let queued: Promise<unknown> = Promise.resolve();

function tokens(value: unknown): value is Tokens {
  const item = value as Partial<Tokens> | null;
  return !!item && typeof item.access_token === "string" && !!item.access_token &&
    typeof item.refresh_token === "string" && !!item.refresh_token &&
    typeof item.access_expires_at === "string" && Number.isFinite(Date.parse(item.access_expires_at)) &&
    typeof item.refresh_expires_at === "string" && Number.isFinite(Date.parse(item.refresh_expires_at));
}

function readLocalTokens() {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return tokens(stored) ? stored : undefined;
  } catch { return undefined; }
}

function readTokens() {
  if (memoryOnly) return session;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return tokens(stored) ? stored : undefined;
  } catch { return session; }
}

function isNewerTokens(candidate: Tokens, baseline: Tokens) {
  const candidateRefresh = Date.parse(candidate.refresh_expires_at);
  const baselineRefresh = Date.parse(baseline.refresh_expires_at);
  if (candidateRefresh !== baselineRefresh) return candidateRefresh > baselineRefresh;
  return Date.parse(candidate.access_expires_at) > Date.parse(baseline.access_expires_at);
}

function openBackupDb() {
  return new Promise<IDBDatabase | undefined>((resolve) => {
    if (typeof indexedDB === "undefined") { resolve(undefined); return; }
    try {
      const request = indexedDB.open(backupDbName, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(backupStoreName)) {
          request.result.createObjectStore(backupStoreName);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}

async function readBackupTokens(): Promise<Tokens | undefined> {
  const db = await openBackupDb();
  if (!db) return;
  try {
    return await new Promise<Tokens | undefined>((resolve) => {
      const tx = db.transaction(backupStoreName, "readonly");
      const req = tx.objectStore(backupStoreName).get(backupRecordKey);
      req.onsuccess = () => resolve(tokens(req.result) ? req.result : undefined);
      req.onerror = () => resolve(undefined);
      tx.onabort = () => resolve(undefined);
    });
  } catch { return undefined; }
  finally { db.close(); }
}

async function writeBackupTokens(next?: Tokens): Promise<void> {
  const db = await openBackupDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(backupStoreName, "readwrite");
      const store = tx.objectStore(backupStoreName);
      if (next) store.put(next, backupRecordKey);
      else store.delete(backupRecordKey);
      tx.oncomplete = () => resolve();
      tx.onabort = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch { /* IndexedDB may be unavailable. */ }
  finally { db.close(); }
}

function persistLocalTokens(next?: Tokens) {
  try {
    if (next) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
    memoryOnly = false;
    return true;
  } catch {
    memoryOnly = true;
    logDiagnostic("api", "account-storage-fallback", { clearing: !next });
    try { localStorage.removeItem(key); } catch { /* Continue using memory and IndexedDB backup. */ }
    return false;
  }
}

const backupReady = (async () => {
  const mutation = storageMutation;
  const backup = await readBackupTokens();
  if (!backup || storageMutation !== mutation) return;
  const local = readLocalTokens();
  if (local && !isNewerTokens(backup, local)) return;
  if (Date.parse(backup.refresh_expires_at) <= Date.now()) {
    await writeBackupTokens();
    return;
  }
  session = backup;
  persistLocalTokens(backup);
  logDiagnostic("api", "account-backup-restored", { hadLocal: !!local });
  window.dispatchEvent(new Event(accountChanged));
})().finally(() => { backupChecked = true; });

function saveTokens(next?: Tokens, previous?: Tokens) {
  storageMutation++;
  if (next && previous && profileSession?.token === previous.refresh_token) {
    profileSession.token = next.refresh_token;
  } else profileSession = undefined;
  session = next;
  persistLocalTokens(next);
  window.dispatchEvent(new Event(accountChanged));
  return writeBackupTokens(next);
}

function serialize<T>(task: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(key, task);
  const next = queued.then(task, task);
  queued = next;
  return next;
}

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const challengeFor = async (verifier: string) =>
  base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

export type LyssnaSignInAction = "approve" | "register";

export function lyssnaSignInUrl(approvalUrl: string, action: LyssnaSignInAction) {
  if (action === "approve") return approvalUrl;
  const approval = new URL(approvalUrl);
  const account = new URL("/register", website);
  account.searchParams.set("return", approval.pathname + approval.search);
  return account.href;
}

export async function beginLyssnaHandoff(signal: AbortSignal): Promise<SignInHandoff | undefined> {
  const verifier = random();
  const response = await lyssnaRequest("/v1/oauth/handoff", { signal, waitForInstall: true, reportUnavailable: true, body: {
    scope, code_challenge: await challengeFor(verifier), code_challenge_method: "S256",
  } });
  signal.throwIfAborted();
  if (response && [404, 405, 501].includes(response.status)) return;
  if (!response) return;
  if (response.status === 422 && (await response.clone().json().catch(() => null))?.error === "invalid_scope") return;
  if (!response.ok) throw await lyssnaResponseError(response, "start sign-in");
  const data = await response.json().catch(() => null);
  const approval = typeof data?.approval_url === "string" ? URL.parse(data.approval_url) : null;
  if (approval?.origin !== website || approval.pathname !== "/connect/approve" || approval.username || approval.password ||
    typeof data.request_id !== "string" || !/^[A-Za-z0-9_-]{16,256}$/.test(data.request_id) ||
    approval.searchParams.get("request") !== data.request_id ||
    typeof data.poll_token !== "string" || !data.poll_token ||
    typeof data.check_code !== "string" || !/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(data.check_code) ||
    !Number.isSafeInteger(data.expires_in) || data.expires_in < 1 ||
    !Number.isSafeInteger(data.interval) || data.interval < 1 || data.interval >= data.expires_in) {
    throw new Error("Lyssna returned an incomplete sign-in request (HANDOFF_RESPONSE_INVALID).");
  }
  return {
    url: approval.href, verifier, pollToken: data.poll_token, checkCode: data.check_code,
    expiresAt: Date.now() + data.expires_in * 1000, interval: data.interval * 1000,
  };
}

function waitForPoll(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, ms);
    function cancel() {
      window.clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

export async function finishLyssnaHandoff(pending: SignInHandoff, signal: AbortSignal, reconnect?: ReconnectAccount,
  reportWait?: (message: string) => void) {
  let interval = pending.interval;
  let lastProblem = "";
  function report(message: string) {
    lastProblem = message;
    reportWait?.(message);
  }
  while (Date.now() < pending.expiresAt) {
    const nextPoll = Math.max(Date.now() + interval, lyssnaRetryAt("/v1/auth/token", "POST"));
    await waitForPoll(Math.min(pending.expiresAt, nextPoll) - Date.now(), signal);
    if (Date.now() >= pending.expiresAt) break;
    if (reconnect) {
      if (cachedLyssnaProfile()?.id !== reconnect.id) throw new Error("Your Lyssna session changed. Start again.");
      if (!("sync" in reconnect) && !lyssnaNeedsStaffAccess(reconnect.moderate)) return;
    } else if (hasLyssnaSession()) return;
    const response = await lyssnaRequest("/v1/auth/token", { signal, waitForInstall: true, reportUnavailable: true, body: {
      grant_type: "urn:lyssna:params:oauth:grant-type:handoff", poll_token: pending.pollToken,
      code_verifier: pending.verifier, client_id: clientId,
    } }).catch(error => {
      if (!signal.aborted && error instanceof Error) report(error.message);
      return undefined;
    });
    signal.throwIfAborted();
    if (!response) continue;
    if (response.status === 429 || response.status >= 500) {
      report((await lyssnaResponseError(response, "finish sign-in")).message);
      continue;
    }
    if (response.ok) {
      await acceptSignIn(response, signal, reconnect);
      return;
    }
    const problem = await response.json().catch(() => null);
    if (problem?.error === "authorization_pending") { report(""); continue; }
    if (problem?.error === "slow_down") {
      interval += 5000;
      report((await lyssnaResponseError(response, "check browser approval", problem.error)).message);
      continue;
    }
    if (problem?.error === "access_denied") throw new Error("Sign-in was declined on Lyssna.");
    if (problem?.error === "expired_token") break;
    throw await lyssnaResponseError(response, "finish sign-in", problem?.error);
  }
  throw new Error(lastProblem ? `${lastProblem} The sign-in request expired.` : "This sign-in request expired (EXPIRED_TOKEN). Start again.");
}

async function acceptSignIn(response: Response, signal: AbortSignal, reconnect?: ReconnectAccount) {
  const next: unknown = await response.json();
  if (!tokens(next)) throw new Error("Lyssna returned an incomplete sign-in (TOKEN_RESPONSE_INVALID).");

  if (reconnect) {
    if (typeof next.scope !== "string" || ("sync" in reconnect ? missingSyncScope(next.scope) : missingStaffScopes(next.scope, reconnect.moderate))) {
      throw new Error("sync" in reconnect ? "Lyssna did not grant sync access." : "Lyssna did not grant staff access.");
    }
    const identity = await lyssnaRequest("/v1/me", { accessToken: next.access_token, signal, waitForInstall: true, reportUnavailable: true });
    signal.throwIfAborted();
    if (!identity) return;
    if (!identity.ok) throw await lyssnaResponseError(identity, "verify your account");
    const profile = await identity.json();
    if (profile?.user?.id !== reconnect.id) {
      throw new Error("Reconnect with the same Lyssna account shown in Settings.");
    }
  }

  await serialize(async () => {
    await backupReady;
    signal.throwIfAborted();
    const previous = readTokens();
    if (reconnect) {
      if (!previous || cachedLyssnaProfile()?.id !== reconnect.id || !("sync" in reconnect) && !lyssnaNeedsStaffAccess(reconnect.moderate)) {
        throw new Error("Your Lyssna session changed. Start again.");
      }
      await saveTokens(next, previous);
    } else if (!previous) await saveTokens(next);
  });
}

export async function beginLyssnaSignIn(reconnect?: ReconnectAccount): Promise<SignIn> {
  prepareLyssnaInstall();
  const verifier = random();
  const state = random();
  const challenge = await challengeFor(verifier);
  const url = new URL("/authorize", website);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirect, state,
    code_challenge: challenge, code_challenge_method: "S256", scope }).toString();
  return { url: url.href, verifier, state, reconnect };
}

export async function finishLyssnaSignIn(pending: SignIn, pasted: string, signal: AbortSignal) {
  const query = new URLSearchParams(pasted.trim().replace(/^.*\?/, ""));
  const code = query.get("code");
  if (query.getAll("state").length !== 1 || query.get("state") !== pending.state) {
    throw new Error("This code belongs to a different sign-in. Start again.");
  }
  if (query.has("error")) throw new Error("Sign-in was cancelled on Lyssna.");
  if (!code || query.getAll("code").length !== 1 || !/^[A-Za-z0-9_-]{16,256}$/.test(code)) {
    throw new Error("Paste the full sign-in result from Lyssna.");
  }
  const response = await lyssnaRequest("/v1/auth/token", { signal, waitForInstall: true, reportUnavailable: true, body: {
    grant_type: "authorization_code", code, code_verifier: pending.verifier, redirect_uri: redirect, client_id: clientId,
  } });
  signal.throwIfAborted();
  if (!response) return;
  if (!response.ok) throw await lyssnaResponseError(response, "exchange the sign-in code");
  await acceptSignIn(response, signal, pending.reconnect);
}

export const hasLyssnaSession = () => Boolean(readTokens());

function missingSyncScope(granted: string) {
  return granted !== "" && !granted.split(/\s+/).includes("sync");
}

export function lyssnaNeedsSyncAccess() {
  const granted = readTokens()?.scope;
  return typeof granted === "string" && missingSyncScope(granted);
}

function missingStaffScopes(granted: string, moderate: boolean) {
  if (granted === "") return false; // An unscoped first-party token retains the account's roles.
  const scopes = granted.split(/\s+/);
  return !scopes.includes("review") || (moderate && !scopes.includes("moderate"));
}

export function lyssnaNeedsStaffAccess(moderate: boolean) {
  const granted = readTokens()?.scope;
  return typeof granted === "string" && missingStaffScopes(granted, moderate);
}

export function subscribeLyssnaAccount(update: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) update();
  };
  window.addEventListener(accountChanged, update);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(accountChanged, update);
    window.removeEventListener("storage", onStorage);
  };
}

export async function lyssnaAccess(rejected?: string, reportUnavailable = false) {
  const current = readTokens();
  if (!current && backupChecked) return;
  const usable = (entry: Tokens) => entry.access_token !== rejected && Date.parse(entry.access_expires_at) - refreshMarginMs > Date.now();
  if (current && usable(current)) return current.access_token;
  return serialize(async () => {
    await backupReady;
    const latest = readTokens();
    if (!latest) return;
    if (usable(latest)) return latest.access_token;
    if (Date.parse(latest.refresh_expires_at) <= Date.now()) {
      logDiagnostic("api", "account-cleared", { reason: "refresh_expired" });
      await saveTokens();
      return;
    }
    let response: Response | undefined;
    try {
      response = await lyssnaRequest("/v1/auth/token", { waitForInstall: true, reportUnavailable, body: {
        grant_type: "refresh_token", refresh_token: latest.refresh_token, client_id: clientId,
      } });
    } catch (error) {
      logDiagnostic("api", "account-refresh-failed", {
        timeout: (error instanceof DOMException && error.name === "TimeoutError") ||
          (error instanceof Error && error.message.includes("(TIMEOUT)")),
      });
      if (reportUnavailable) throw error;
      return;
    }
    if (!response) return;
    if (response.ok) {
      const next: unknown = await response.json().catch(() => null);
      if (tokens(next)) {
        await saveTokens(next, latest);
        return next.access_token;
      }
      logDiagnostic("api", "account-refresh-failed", { status: response.status, code: "token_response_invalid" });
      if (reportUnavailable) throw new Error("Lyssna returned an incomplete session (TOKEN_RESPONSE_INVALID).");
      return;
    }
    // Only Lyssna refusing the refresh token ends the sign-in.
    const problem = await response.clone().json().catch(() => null) as { error?: string } | null;
    logDiagnostic("api", "account-refresh-failed", { status: response.status, code: problem?.error ?? "unknown" });
    if (problem?.error === "invalid_grant") {
      logDiagnostic("api", "account-cleared", { reason: "invalid_grant" });
      await saveTokens();
    } else if (reportUnavailable) throw await lyssnaResponseError(response, "renew your Lyssna session", problem?.error);
  });
}

export async function lyssnaAccountRequest(path: string, body?: object, method?: "PUT" | "PATCH" | "DELETE", accountId?: string,
  reportUnavailable = false) {
  const expected = accountId ? currentProfileSession() : undefined;
  if (accountId && expected?.profile?.id !== accountId) return;
  const accountUnchanged = () => !expected || currentProfileSession() === expected;
  let accessToken = await lyssnaAccess(undefined, reportUnavailable);
  if (!accessToken || !accountUnchanged()) return;
  const options = { body, method, waitForInstall: !!body || reportUnavailable, reportUnavailable };
  const response = await lyssnaRequest(path, { ...options, accessToken });
  if (response?.status !== 401) return response;
  const rejected = await response.clone().json().catch(() => null) as { error?: string } | null;
  if (rejected?.error !== "unauthorized") return response;
  accessToken = await lyssnaAccess(accessToken, reportUnavailable);
  return accessToken && accountUnchanged() ? lyssnaRequest(path, { ...options, accessToken }) : response;
}

/** An event stream of the signed-in account, with one retry on a rejected access token. */
export async function lyssnaAccountStream(path: string, signal: AbortSignal) {
  let accessToken = await lyssnaAccess();
  if (!accessToken) return;
  const response = await lyssnaStream(path, accessToken, signal);
  if (response?.status !== 401) return response;
  const rejected = await response.clone().json().catch(() => null) as { error?: string } | null;
  if (rejected?.error !== "unauthorized") return response;
  accessToken = await lyssnaAccess(accessToken);
  return accessToken ? lyssnaStream(path, accessToken, signal) : response;
}

function currentProfileSession() {
  const token = readTokens()?.refresh_token;
  if (!token) profileSession = undefined;
  else if (profileSession?.token !== token) profileSession = { token, identity: Symbol() };
  return profileSession;
}

export function lyssnaSessionIdentity() { return currentProfileSession()?.identity; }

export function cachedLyssnaProfile() { return currentProfileSession()?.profile; }

const profileListeners = new Set<(profile: LyssnaProfile) => void>();

export function onLyssnaProfile(listener: (profile: LyssnaProfile) => void) {
  profileListeners.add(listener);
  const profile = cachedLyssnaProfile();
  if (profile) listener(profile);
  return () => { profileListeners.delete(listener); };
}

export async function readLyssnaProfile(): Promise<LyssnaProfile | undefined> {
  const current = currentProfileSession();
  if (!current) return;
  return current.pending ??= fetchLyssnaProfile().then(profile => {
    if (currentProfileSession() !== current) return;
    if (profile) {
      current.profile = profile;
      profileListeners.forEach(listener => listener(profile));
    }
    return profile;
  }).finally(() => { current.pending = undefined; });
}

async function fetchLyssnaProfile(): Promise<LyssnaProfile | undefined> {
  const response = await lyssnaAccountRequest("/v1/me", undefined, undefined, undefined, true);
  if (!response) return;
  if (!response.ok) throw await lyssnaResponseError(response, "load your account");
  const profile = await response.json() as {
    user?: { id?: string; username?: string; avatar_url?: string; role?: string; reputation?: number; email_verified?: boolean };
    tier?: { name?: string; level?: number };
  } | null;
  const user = profile?.user;
  if (typeof user?.username !== "string" || !user.username) return;
  return {
    id: typeof user.id === "string" && user.id ? user.id : undefined,
    username: user.username,
    avatarUrl: typeof user.avatar_url === "string" && user.avatar_url.startsWith("https://") ? user.avatar_url : undefined,
    role: typeof user.role === "string" && user.role ? user.role : undefined,
    reputation: typeof user.reputation === "number" && Number.isFinite(user.reputation) ? user.reputation : undefined,
    tier: typeof profile?.tier?.name === "string" && profile.tier.name ? profile.tier.name : undefined,
    tierLevel: typeof profile?.tier?.level === "number" && Number.isInteger(profile.tier.level) ? profile.tier.level : undefined,
    emailVerified: typeof user.email_verified === "boolean" ? user.email_verified : undefined,
  };
}

export async function lyssnaSignOut() {
  await serialize(async () => {
    await backupReady;
    const previous = readTokens();
    clearActAs();
    logDiagnostic("api", "account-cleared", { reason: "sign_out" });
    await saveTokens();
    if (previous) await lyssnaRequest("/v1/auth/logout", { body: {}, accessToken: previous.access_token, waitForInstall: true }).catch(() => {});
  });
}
