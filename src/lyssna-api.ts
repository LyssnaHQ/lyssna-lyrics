import { observeReviewLinkPolicy } from "./review-link-policy";
import { diagnosticLoggingEnabled, logDiagnostic } from "./diagnostics";

const lyssnaApiOrigin = "https://api.lyssna.org";
const projectKey = "lk_pub_0eaYf5RZnJ-pj2NfP2k2QWVlOZDFTdPK";
const installKey = "lyssna-lyrics.api.install";
const retryKey = "lyssna-lyrics.api.install-retry";
const clientKey = "lyssna-lyrics.api.play-client";
export const lyssnaInstallReady = "lyssna-lyrics:api-install-ready";
export const lyssnaApiNotice = "lyssna-lyrics:api-notice";
export const presencePath = "/v1/presence";
export const spotifyWrappedPath = "/v1/spotify/wrapped";
const presenceListeners = new Set<(seconds: number) => void>();

let install: string | undefined;
let registering: Promise<string | undefined> | undefined;
let registerAfter = 0;
let retryAfter = 0;
let retryStatus = 0;
let retryEndpoint: string | undefined;
let delay = 30_000;
let blocked: Error | undefined;
let installError: Error | undefined;

export function retryAfterMs(header: string | null | undefined, now = Date.now()) {
  const value = header?.trim();
  if (!value) return;
  const wait = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  if (Number.isFinite(wait) && wait >= 0) return wait;
}

function retryIn(ms: number) {
  const seconds = Math.max(1, Math.ceil(ms / 1_000));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

export async function lyssnaResponseError(response: Response, action: string, serverCode?: unknown) {
  const code = serverCode ?? (response.bodyUsed ? undefined : (await response.clone().json().catch(() => null))?.error);
  const reference = `HTTP ${response.status}${typeof code === "string" && /^[a-z][a-z0-9_]{0,59}$/.test(code) ? ` · ${code}` : ""}`;
  const wait = retryAfterMs(response.headers.get("Retry-After"));
  const coolingDown = response.status === retryStatus ? retryAfter - Date.now() : 0;
  const pause = Math.max(wait ?? 0, coolingDown);
  const retry = pause > 0 ? ` Try again in ${retryIn(pause)}.` : "";
  if (response.status === 429) return new Error(`Lyssna limited this request (${reference}).${retry}`);
  if (response.status >= 500) return new Error(`Lyssna couldn’t ${action} (${reference}).${retry}`);
  return new Error(`Lyssna rejected the request to ${action} (${reference}).`);
}

function connectionError(error: unknown) {
  return error instanceof DOMException && error.name === "TimeoutError"
    ? new Error("Lyssna didn’t respond in time (TIMEOUT).")
    : new Error("Spotify couldn’t reach the Lyssna API or read its response (NETWORK_ERROR).");
}

function localRequestError(path: string) {
  if (!navigator.onLine) return new Error("Spotify is offline (OFFLINE).");
  if (blocked) return blocked;
  if (path !== presencePath && Date.now() < retryAfter) {
    return new Error(`Lyssna Lyrics paused requests after the API returned HTTP ${retryStatus} (CLIENT_BACKOFF). Try again in ${retryIn(retryAfter - Date.now())}.`);
  }
}

function saved(key: string) {
  try { return localStorage.getItem(key) ?? undefined; }
  catch { return undefined; }
}

function save(key: string, value: string) {
  try { localStorage.setItem(key, value); }
  catch { /* Keep using the in-memory install if storage is unavailable. */ }
}

type RequestOptions = { body?: object; method?: "POST" | "PUT" | "DELETE"; etag?: string; accessToken?: string;
  waitForInstall?: boolean; revalidate?: boolean; signal?: AbortSignal; reportUnavailable?: boolean };

export function watchPresenceHeader(listener: (seconds: number) => void) {
  presenceListeners.add(listener);
  return () => { presenceListeners.delete(listener); };
}

function observePresence(response: Response) {
  const header = response.headers.get("Lyssna-Presence") ?? "";
  if (!/^\d+$/.test(header)) return;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  presenceListeners.forEach(listener => listener(Math.max(300, Math.min(86_400, seconds))));
}

function limitEndpoint(pathname: string) {
  if (pathname === "/v1/me/submissions") return pathname;
  const group = /^\/v1\/(auth|external|gimmicks|lyrics|me|motion-artwork|oauth|queue|revisions|songs|submissions|tracks|users)(?:\/|$)/.exec(pathname)?.[1];
  return group ? `/v1/${group}` : "other";
}

async function send(path: string, { body, method, etag, installation, accessToken, revalidate, signal, keepalive }: RequestOptions & {
  installation?: string; keepalive?: boolean;
}) {
  const url = new URL(path, lyssnaApiOrigin);
  if (url.origin !== lyssnaApiOrigin) throw new Error("Invalid Lyssna API address.");
  const headers = new Headers({ "Lyssna-Key": projectKey });
  if (installation) headers.set("Lyssna-Install", installation);
  if (etag) headers.set("If-None-Match", etag);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (body) headers.set("Content-Type", body instanceof Blob ? body.type : "application/json");
  const wrapped = url.pathname === spotifyWrappedPath;
  const timeout = AbortSignal.timeout(wrapped ? 20_000 : 8_000);
  const requestMethod = method ?? (body ? "POST" : "GET");
  const response = await fetch(url, {
    headers, method: requestMethod, body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
    cache: wrapped ? "no-store" : revalidate ? "no-cache" : undefined,
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", keepalive,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (installation && !signal?.aborted) observePresence(response);
  if (!signal?.aborted) observeReviewLinkPolicy(response.headers.get("Lyssna-Link-Policy"));
  const source = url.searchParams.get("source");
  const limited = response.status === 429 || (response.status === 503 && response.headers.has("Retry-After"));
  if (!wrapped && url.pathname !== presencePath && limited && source !== "apple_music") {
    const endpoint = limitEndpoint(url.pathname);
    if (response.status === 429 && (source === "lyssna,apple_music" || (url.pathname === "/v1/submissions" && body))) {
      const problem = await response.clone().json().catch(() => null) as { error?: string; message?: string } | null;
      if (problem?.error === "open_limit" ||
          (problem?.error === "daily_cap" && problem.message?.includes("Apple Music lookups"))) {
        logDiagnostic("api", "limit-response", {
          endpoint, method: requestMethod, status: response.status,
          retryAfterMs: retryAfterMs(response.headers.get("Retry-After")), code: problem.error,
          sharedCooldownExtended: false,
        });
        return { response };
      }
    }
    const now = Date.now();
    const wait = retryAfterMs(response.headers.get("Retry-After"), now);
    const nextRetry = now + Math.max(wait ?? 0, delay);
    const extended = nextRetry > retryAfter;
    if (extended) {
      retryAfter = nextRetry;
      retryStatus = response.status;
      retryEndpoint = endpoint;
    }
    logDiagnostic("api", "limit-response", {
      endpoint, method: requestMethod, status: response.status, retryAfterMs: wait,
      sharedCooldownExtended: extended, sharedCooldownMs: retryAfter - now,
    });
    delay = Math.min(delay * 2, 15 * 60_000);
  } else if (response.ok || response.status === 304 || response.status === 404) {
    if (Date.now() >= retryAfter) delay = 30_000;
  }
  if (response.status === 401 || response.status === 403) {
    const { error, message } = await response.clone().json().catch(() => ({}));
    if (error === "invalid_key" || error === "blocked" || error === "app_suspended") {
      if (!blocked) {
        blocked = await lyssnaResponseError(response, "connect this installation", error);
        const notice = error === "invalid_key" ? "The Lyssna Lyrics API key was rejected. Contact Lyssna support."
          : typeof message === "string" && message.trim() && message.length <= 200 ? message
          : "The Lyssna Lyrics API has blocked access for this installation.";
        window.dispatchEvent(new CustomEvent(lyssnaApiNotice, { detail: notice }));
      }
    }
    return { response, error };
  }
  return { response };
}

async function solve(challenge: string, difficulty: number, expires: number) {
  const encoder = new TextEncoder();
  for (let counter = 0; Date.now() < expires; counter += 64) {
    const hashes = await Promise.all(Array.from({ length: 64 }, (_, i) =>
      crypto.subtle.digest("SHA-256", encoder.encode(`${challenge}:${counter + i}`))));
    const found = hashes.findIndex((hash) => {
      let remaining = difficulty;
      for (const byte of new Uint8Array(hash)) {
        if (remaining <= Math.clz32(byte) - 24) return true;
        if (byte !== 0) return false;
        remaining -= 8;
      }
      return false;
    });
    if (found >= 0) return String(counter + found);
  }
}

function register(rejected?: string) {
  if (registering) return registering;
  async function work() {
    const stored = saved(installKey) || undefined;
    if (stored && stored !== rejected) return install = stored;
    if (blocked || Date.now() < Math.max(retryAfter, registerAfter, Number(saved(retryKey)) || 0)) return;
    registerAfter = Date.now() + 30_000;
    save(retryKey, String(registerAfter));
    installError = undefined;
    try {
      const challengeResponse = await send("/v1/installs/challenge", { body: {} });
      if (!challengeResponse.response.ok) {
        installError = await lyssnaResponseError(challengeResponse.response, "start plugin registration");
        return;
      }
      const { challenge, difficulty, expires_at } = await challengeResponse.response.json().catch(() => null) ?? {};
      const expires = Date.parse(expires_at);
      if (typeof challenge !== "string" || !Number.isInteger(difficulty) || difficulty < 0 || difficulty > 28 ||
        !Number.isFinite(expires) || expires <= Date.now()) {
        installError = new Error("Lyssna returned an invalid registration challenge (INSTALL_CHALLENGE_INVALID).");
        return;
      }
      const counter = await solve(challenge, difficulty, expires);
      if (counter === undefined) installError = new Error("Lyssna’s registration challenge expired (INSTALL_CHALLENGE_EXPIRED).");
      if (counter === undefined || blocked || Date.now() < retryAfter) return;
      const result = await send("/v1/installs", { body: { challenge, counter } });
      if (!result.response.ok) {
        installError = await lyssnaResponseError(result.response, "register this plugin");
        return;
      }
      const { install: registered } = await result.response.json().catch(() => null) ?? {};
      if (typeof registered !== "string" || !registered) {
        installError = new Error("Lyssna didn’t return an installation ID (INSTALL_RESPONSE_INVALID).");
        return;
      }
      install = registered;
      save(installKey, registered);
      save(retryKey, "0");
      registerAfter = 0;
      window.dispatchEvent(new Event(lyssnaInstallReady));
      return install;
    } catch (error) {
      installError = connectionError(error);
      return undefined;
    } finally {
      if (!install) {
        registerAfter = Math.max(Date.now() + 30_000, retryAfter);
        save(retryKey, String(registerAfter));
      }
    }
  }
  registering = (navigator.locks ? navigator.locks.request(installKey, work) : work())
    .catch(() => undefined).finally(() => { registering = undefined; });
  return registering;
}

export function prepareLyssnaInstall() {
  if (!install && !saved(installKey)) void register();
}

export async function lyssnaRequest(path: string, options: RequestOptions = {}) {
  const allowed = () => {
    if (options.signal?.aborted) return false;
    const available = !blocked && navigator.onLine && (path === presencePath || Date.now() >= retryAfter);
    if (!available && options.reportUnavailable) throw localRequestError(path);
    return available;
  };
  const sendRequest = async (installation: string) => {
    try { return await send(path, { ...options, installation }); }
    catch (error) {
      if (options.reportUnavailable && !options.signal?.aborted) throw connectionError(error);
      throw error;
    }
  };
  const missingInstall = (): undefined => {
    if (options.signal?.aborted || !options.reportUnavailable) return;
    const retry = Math.max(registerAfter, Number(saved(retryKey)) || 0) - Date.now();
    if (installError && retry > 0) throw installError;
    allowed();
    if (retry > 0) throw new Error(`Spotify is waiting to register with Lyssna (INSTALL_BACKOFF). Try again in ${retryIn(retry)}.`);
    throw new Error("Spotify couldn’t register with Lyssna (INSTALL_UNAVAILABLE).");
  };
  if (!allowed()) return;
  const installation = (install ??= saved(installKey) || undefined) ?? (options.waitForInstall ? await register() : undefined);
  if (!installation) { if (!options.body) void register(); return missingInstall(); }
  if (!allowed()) return;
  const first = await sendRequest(installation);
  if (first.error !== "install_required") return first.response;
  if (!allowed()) return;
  if (install === installation) {
    install = undefined;
    if (saved(installKey) === installation) save(installKey, "");
  }
  if (options.body && !options.waitForInstall) { void register(installation); return first.response; }
  const replacement = await register(installation);
  if (replacement && allowed()) {
    const retried = await sendRequest(replacement);
    if (retried.error === "install_required") {
      blocked = await lyssnaResponseError(retried.response, "register the replacement plugin installation", retried.error);
      save(retryKey, String(Date.now() + 30_000));
      if (install === replacement) install = undefined;
      if (saved(installKey) === replacement) save(installKey, "");
      window.dispatchEvent(new CustomEvent(lyssnaApiNotice, {
        detail: "The Lyssna Lyrics API rejected the replacement install. Contact Lyssna support.",
      }));
    }
    return retried.response;
  }
  return missingInstall();
}

export function leaveLyssnaPresence() {
  const installation = install ?? (saved(installKey) || undefined);
  if (installation && !blocked) void send(presencePath, { method: "DELETE", installation, keepalive: true }).catch(() => {});
}

export const lyssnaRetryAt = () => retryAfter;

export function lyssnaCooldownDiagnostic() {
  if (!diagnosticLoggingEnabled()) return;
  const remainingMs = retryAfter - Date.now();
  if (remainingMs > 0) return { cooldownEndpoint: retryEndpoint, cooldownStatus: retryStatus, remainingMs };
}

/** Opens a server-sent event stream. It has no timeout: it stays open until the signal aborts or the API ends it. */
export async function lyssnaStream(path: string, accessToken: string, signal: AbortSignal) {
  const url = new URL(path, lyssnaApiOrigin);
  if (url.origin !== lyssnaApiOrigin) throw new Error("Invalid Lyssna API address.");
  if (blocked) return;
  const installation = install ?? (saved(installKey) || undefined);
  const headers = new Headers({ "Lyssna-Key": projectKey, Accept: "text/event-stream", Authorization: `Bearer ${accessToken}` });
  if (installation) headers.set("Lyssna-Install", installation);
  const response = await fetch(url, { headers, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal });
  if (installation && !signal.aborted) observePresence(response);
  return response;
}

let playClient: string | undefined;
function listener() {
  if (!playClient) {
    playClient = saved(clientKey) || crypto.randomUUID();
    save(clientKey, playClient);
  }
  return playClient;
}

/** Lyrics from a source outside Lyssna (Apple Music) have no song, so the play is counted for the install. */
export function sendLyssnaExternalPlay(source: "apple_music", id: string) {
  if (!install && !saved(installKey)) return;
  void lyssnaRequest(`/v1/external/${source}/${id}/play`, { body: { client_id: listener() } }).catch(() => {});
}

export function sendLyssnaPlay(songId: string, accessToken?: string) {
  if (!install && !saved(installKey)) return;
  void lyssnaRequest(`/v1/songs/${songId}/play`, { body: { client_id: listener() }, accessToken }).catch(() => {});
  // Counted once per install per song a day, for the views on lyssna.org/stats.
  void lyssnaRequest(`/v1/songs/${songId}/views`, { body: { client: "plugin" } }).catch(() => {});
}
