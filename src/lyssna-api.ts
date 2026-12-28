import { tryReadLocal, tryWriteLocal } from "./local-storage";
import { retryAfterMs } from "./retry-after";
import { observeReviewLinkPolicy } from "./review-link-version";
import { observeCapitals } from "./lyssna/capital-guide";
import { observeSyllables } from "./creator/syllable-guide";
import { diagnosticLoggingEnabled, logDiagnostic } from "./diagnostics";

export const lyssnaApiOrigin = "https://api.lyssna.org";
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
// One route's limit says nothing about the others, so each backs off alone.
type Wait = { until: number; delay: number; status: number; endpoint: string };
const waits = new Map<string, Wait>();
const held = new WeakMap<Response, number>();
let blocked: Error | undefined;
let installError: Error | undefined;

/** A route's name, with ids in the path folded together. */
function route(path: string, method: string) {
  const { pathname } = new URL(path, lyssnaApiOrigin);
  return `${method} ${pathname.split("/").map((part, i) => i > 1 && /[0-9A-Z]/.test(part) ? "*" : part).join("/")}`;
}

const methodFor = ({ method, body }: { method?: string; body?: object }) => method ?? (body ? "POST" : "GET");

export function lyssnaRetryAt(path: string, method = "GET") {
  return waits.size ? waits.get(route(path, method))?.until ?? 0 : 0;
}
const installRetryAt = () => Math.max(lyssnaRetryAt("/v1/installs/challenge", "POST"), lyssnaRetryAt("/v1/installs", "POST"));

function retryIn(ms: number) {
  const seconds = Math.max(1, Math.ceil(ms / 1_000));
  if (seconds < 60) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

type ResponseProblem = { error?: string; message?: string };
const problems = new WeakMap<Response, Promise<ResponseProblem | null>>();

// Transport, account and UI code can inspect the same rejection. Read a
// single clone so the caller still owns the original body.
export function responseProblem(response: Response) {
  let result = problems.get(response);
  if (!result) {
    result = response.clone().json().catch(() => null);
    problems.set(response, result);
  }
  return result;
}

// Final consumers can use the original body directly if no earlier layer read it.
export function consumeProblem(response?: Response): Promise<ResponseProblem | null> | undefined {
  return response && (problems.get(response) ?? response.json().catch(() => null));
}

export async function lyssnaResponseError(response: Response, action: string, serverCode?: unknown) {
  const code = serverCode ?? (response.bodyUsed ? undefined : (await responseProblem(response))?.error);
  const reference = `HTTP ${response.status}${typeof code === "string" && /^[a-z][a-z0-9_]{0,59}$/.test(code) ? ` · ${code}` : ""}`;
  const wait = retryAfterMs(response.headers.get("Retry-After"));
  const coolingDown = (held.get(response) ?? 0) - Date.now();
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

function localRequestError(path: string, method: string) {
  if (!navigator.onLine) return new Error("Spotify is offline (OFFLINE).");
  if (blocked) return blocked;
  const wait = waits.get(route(path, method));
  if (path !== presencePath && wait && Date.now() < wait.until) {
    return new Error(`Lyssna Lyrics paused this request after the API returned HTTP ${wait.status} (CLIENT_BACKOFF). Try again in ${retryIn(wait.until - Date.now())}.`);
  }
}

function saved(key: string) {
  return tryReadLocal(key) ?? undefined;
}

type RequestOptions = { body?: object; method?: "POST" | "PUT" | "PATCH" | "DELETE"; etag?: string; accessToken?: string;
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
  if (pathname === "/v1/me/submissions" || pathname === "/v1/credit-preview") return pathname;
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
  const credit = url.pathname === "/v1/credit-preview";
  const writingLyrics = !!body && (url.pathname === "/v1/submissions" || url.pathname.endsWith("/ttml"));
  const timeout = AbortSignal.timeout(credit ? 15_000 : writingLyrics || wrapped || url.pathname === "/v1/auth/token" ? 20_000 : 8_000);
  const requestMethod = methodFor({ method, body });
  const response = await fetch(url, {
    headers, method: requestMethod, body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
    cache: credit || wrapped || url.pathname === "/v1/submissions/pending" ? "no-store" : revalidate ? "no-cache" : undefined,
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", keepalive,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (installation && !signal?.aborted) observePresence(response);
  if (!signal?.aborted) observeReviewLinkPolicy(response.headers.get("Lyssna-Link-Policy"));
  if (!signal?.aborted && url.pathname !== "/v1/syllables/en") {
    observeSyllables(response.headers.get("Lyssna-Syllables") ?? "", requestSyllables);
  }
  if (!signal?.aborted && url.pathname !== "/v1/capitals/en") {
    observeCapitals(response.headers.get("Lyssna-Capitals") ?? "", requestCapitals);
  }
  // Lyssna's apps get no Retry-After on a busy motion artwork lookup, but it is still worth asking again later.
  const limited = response.status === 429 ||
    (response.status === 503 && (response.headers.has("Retry-After") || url.pathname === "/v1/motion-artwork"));
  if (limited && !wrapped && url.pathname !== presencePath && url.searchParams.get("source") !== "apple_music") {
    const key = route(url.pathname, requestMethod);
    const endpoint = limitEndpoint(url.pathname);
    if (response.status === 429 && (url.pathname.startsWith("/v1/lyrics/") || (url.pathname === "/v1/submissions" && body))) {
      const problem = await responseProblem(response);
      if (problem?.error === "open_limit" ||
          (problem?.error === "daily_cap" && problem.message?.includes("Apple Music lookups"))) {
        logDiagnostic?.("api", "limit-response", {
          endpoint, method: requestMethod, status: response.status,
          retryAfterMs: retryAfterMs(response.headers.get("Retry-After")), code: problem.error,
          cooldownExtended: false,
        });
        return { response };
      }
    }
    const now = Date.now();
    const wait = retryAfterMs(response.headers.get("Retry-After"), now);
    const last = waits.get(key);
    const delay = last?.delay ?? 30_000;
    const nextRetry = now + (credit ? (wait ?? 5000) : Math.max(wait ?? 0, delay));
    const extended = nextRetry > (last?.until ?? 0);
    const until = extended ? nextRetry : last!.until;
    waits.set(key, { until, delay: Math.min(delay * 2, 15 * 60_000), status: response.status, endpoint });
    held.set(response, until);
    logDiagnostic?.("api", "limit-response", {
      endpoint, method: requestMethod, status: response.status, retryAfterMs: wait,
      cooldownExtended: extended, cooldownMs: until - now,
    });
  } else if (waits.size && (response.ok || response.status === 304 || response.status === 404)) {
    const key = route(url.pathname, requestMethod);
    if (Date.now() >= (waits.get(key)?.until ?? 0)) waits.delete(key);
  }
  if (response.status === 401 || response.status === 403) {
    const { error, message } = await responseProblem(response) ?? {};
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
    if (blocked || Date.now() < Math.max(installRetryAt(), registerAfter, Number(saved(retryKey)) || 0)) return;
    registerAfter = Date.now() + 30_000;
    tryWriteLocal(retryKey, String(registerAfter));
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
      if (counter === undefined || blocked || Date.now() < installRetryAt()) return;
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
      tryWriteLocal(installKey, registered);
      tryWriteLocal(retryKey, "0");
      registerAfter = 0;
      window.dispatchEvent(new Event(lyssnaInstallReady));
      return install;
    } catch (error) {
      installError = connectionError(error);
      return undefined;
    } finally {
      if (!install) {
        registerAfter = Math.max(Date.now() + 30_000, installRetryAt());
        tryWriteLocal(retryKey, String(registerAfter));
      }
    }
  }
  registering = (navigator.locks ? navigator.locks.request(installKey, work) : work())
    .catch(() => undefined).finally(() => { registering = undefined; });
  return registering;
}

const requestSyllables = (etag?: string) => lyssnaRequest("/v1/syllables/en", { etag, revalidate: true, waitForInstall: true });
const requestCapitals = (etag?: string) => lyssnaRequest("/v1/capitals/en", { etag, revalidate: true, waitForInstall: true });

export function prepareLyricGuides() {
  observeSyllables("", requestSyllables);
  observeCapitals("", requestCapitals);
}

export function prepareLyssnaInstall() {
  if (!install && !saved(installKey)) void register();
}

function forget(rejected: string) {
  if (install !== rejected) return;
  install = undefined;
  if (saved(installKey) === rejected) tryWriteLocal(installKey, "");
}

export async function lyssnaRequest(path: string, options: RequestOptions = {}) {
  const allowed = () => {
    if (options.signal?.aborted) return false;
    const method = methodFor(options);
    const available = !blocked && navigator.onLine && (path === presencePath || Date.now() >= lyssnaRetryAt(path, method));
    if (!available && options.reportUnavailable) throw localRequestError(path, method);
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
  forget(installation);
  if (options.body && !options.waitForInstall) { void register(installation); return first.response; }
  const replacement = await register(installation);
  if (replacement && allowed()) {
    const retried = await sendRequest(replacement);
    if (retried.error === "install_required") {
      blocked = await lyssnaResponseError(retried.response, "register the replacement plugin installation", retried.error);
      tryWriteLocal(retryKey, String(Date.now() + 30_000));
      if (install === replacement) install = undefined;
      if (saved(installKey) === replacement) tryWriteLocal(installKey, "");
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

export function lyssnaCooldownDiagnostic(path: string, method = "GET") {
  if (!diagnosticLoggingEnabled()) return;
  const wait = waits.get(route(path, method));
  const remainingMs = (wait?.until ?? 0) - Date.now();
  if (wait && remainingMs > 0) return { cooldownEndpoint: wait.endpoint, cooldownStatus: wait.status, remainingMs };
}

/** Opens a server-sent event stream. It has no timeout: it stays open until the signal aborts or the API ends it. */
export async function lyssnaStream(path: string, accessToken: string, signal: AbortSignal) {
  const url = new URL(path, lyssnaApiOrigin);
  if (url.origin !== lyssnaApiOrigin) throw new Error("Invalid Lyssna API address.");
  if (blocked) return;
  const open = async (installation?: string) => {
    const headers = new Headers({ "Lyssna-Key": projectKey, Accept: "text/event-stream", Authorization: `Bearer ${accessToken}` });
    if (installation) headers.set("Lyssna-Install", installation);
    const response = await fetch(url, { headers, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal });
    if (installation && !signal.aborted) observePresence(response);
    return response;
  };
  const installation = install ?? (saved(installKey) || undefined);
  const response = await open(installation);
  if (response.status !== 401) return response;
  const { error } = await responseProblem(response) ?? {};
  if (error !== "install_required" || signal.aborted) return response;
  if (installation) forget(installation);
  const replacement = await register(installation);
  return replacement && !signal.aborted ? open(replacement) : response;
}

let playClient: string | undefined;
function listener() {
  if (!playClient) {
    playClient = saved(clientKey) || crypto.randomUUID();
    tryWriteLocal(clientKey, playClient);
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
}
