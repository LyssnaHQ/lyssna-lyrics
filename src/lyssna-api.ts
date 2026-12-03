import { observeReviewLinkPolicy } from "./review-link-policy";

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
let retryAfter = 0;
let delay = 30_000;
let blocked = false;

export function retryAfterMs(header: string | null | undefined, now = Date.now()) {
  const value = header?.trim();
  if (!value) return;
  const wait = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  if (Number.isFinite(wait) && wait >= 0) return wait;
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
  waitForInstall?: boolean; revalidate?: boolean; signal?: AbortSignal };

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
  const response = await fetch(url, {
    headers, method: method ?? (body ? "POST" : "GET"), body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
    cache: wrapped ? "no-store" : revalidate ? "no-cache" : undefined,
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", keepalive,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (installation && !signal?.aborted) observePresence(response);
  if (!signal?.aborted) observeReviewLinkPolicy(response.headers.get("Lyssna-Link-Policy"));
  const source = url.searchParams.get("source");
  const limited = response.status === 429 || (response.status === 503 && response.headers.has("Retry-After"));
  if (!wrapped && url.pathname !== presencePath && limited && source !== "apple_music") {
    if (response.status === 429 && (source === "lyssna,apple_music" || (url.pathname === "/v1/submissions" && body))) {
      const problem = await response.clone().json().catch(() => null) as { error?: string; message?: string } | null;
      if (problem?.error === "open_limit" ||
          (problem?.error === "daily_cap" && problem.message?.includes("Apple Music lookups"))) return { response };
    }
    const wait = retryAfterMs(response.headers.get("Retry-After"));
    retryAfter = Math.max(retryAfter, Date.now() + Math.max(wait ?? 0, delay));
    delay = Math.min(delay * 2, 15 * 60_000);
  } else if (response.ok || response.status === 304 || response.status === 404) {
    if (Date.now() >= retryAfter) delay = 30_000;
  }
  if (response.status === 401 || response.status === 403) {
    const { error, message } = await response.clone().json().catch(() => ({}));
    if (error === "invalid_key" || error === "blocked" || error === "app_suspended") {
      if (!blocked) {
        blocked = true;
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
    try {
      const challengeResponse = await send("/v1/installs/challenge", { body: {} });
      if (!challengeResponse.response.ok) return;
      const { challenge, difficulty, expires_at } = await challengeResponse.response.json();
      const expires = Date.parse(expires_at);
      if (typeof challenge !== "string" || !Number.isInteger(difficulty) || difficulty < 0 || difficulty > 28 ||
        !Number.isFinite(expires) || expires <= Date.now()) return;
      const counter = await solve(challenge, difficulty, expires);
      if (counter === undefined || blocked || Date.now() < retryAfter) return;
      const result = await send("/v1/installs", { body: { challenge, counter } });
      if (!result.response.ok) return;
      const { install: registered } = await result.response.json();
      if (typeof registered !== "string" || !registered) return;
      install = registered;
      save(installKey, registered);
      save(retryKey, "0");
      registerAfter = 0;
      window.dispatchEvent(new Event(lyssnaInstallReady));
      return install;
    } catch {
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
  const allowed = () => !blocked && !options.signal?.aborted && navigator.onLine && (path === presencePath || Date.now() >= retryAfter);
  if (!allowed()) return;
  const installation = (install ??= saved(installKey) || undefined) ?? (options.waitForInstall ? await register() : undefined);
  if (!installation) { if (!options.body) void register(); return; }
  if (!allowed()) return;
  const first = await send(path, { ...options, installation });
  if (first.error !== "install_required") return first.response;
  if (!allowed()) return;
  if (install === installation) {
    install = undefined;
    if (saved(installKey) === installation) save(installKey, "");
  }
  if (options.body && !options.waitForInstall) { void register(installation); return first.response; }
  const replacement = await register(installation);
  if (replacement && allowed()) {
    const retried = await send(path, { ...options, installation: replacement });
    if (retried.error === "install_required") {
      blocked = true;
      save(retryKey, String(Date.now() + 30_000));
      if (install === replacement) install = undefined;
      if (saved(installKey) === replacement) save(installKey, "");
      window.dispatchEvent(new CustomEvent(lyssnaApiNotice, {
        detail: "The Lyssna Lyrics API rejected the replacement install. Contact Lyssna support.",
      }));
    }
    return retried.response;
  }
}

export function leaveLyssnaPresence() {
  const installation = install ?? (saved(installKey) || undefined);
  if (installation && !blocked) void send(presencePath, { method: "DELETE", installation, keepalive: true }).catch(() => {});
}

export const lyssnaRetryAt = () => retryAfter;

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
