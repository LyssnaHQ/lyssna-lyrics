import { onVisibilityChange } from "./listen";
import { ignoreFailure } from "./ignore-failure";
import { retryAfterMs } from "./retry-after";
import { leaveLyssnaPresence, lyssnaRequest, presencePath, watchPresenceHeader } from "./lyssna-api";

const ownerKey = Symbol.for("lyssna-lyrics.presence-owner");
const minute = 60_000;
const defaultIdleWait = 3_600_000 - minute;

export function startLyssnaPresence() {
  const runtime = window as Window & { [ownerKey]?: object };
  const owner = {};
  runtime[ownerKey] = owner;
  const ownsPresence = () => runtime[ownerKey] === owner;
  let suspended = false;
  let timer = 0;
  let due = Date.now();
  let firstIdleDeadline = due + defaultIdleWait;
  let retryAt = 0;
  let retried = false;
  let heard = 0;
  let pending: AbortController | undefined;

  function arm() {
    window.clearTimeout(timer);
    if (ownsPresence() && !suspended && navigator.onLine && Number.isFinite(due)) {
      const wait = Math.max(0, Math.max(due, retryAt) - Date.now());
      timer = window.setTimeout(() => { void ping(); }, Math.min(wait, 2_147_483_647));
    }
  }

  const unwatch = watchPresenceHeader(seconds => {
    if (!ownsPresence() || suspended) return;
    heard++;
    due = Date.now() + seconds * 1000 - minute;
    retried = false;
    arm();
  });

  async function ping() {
    if (!ownsPresence() || suspended || pending || !navigator.onLine) return;
    if (Date.now() < Math.max(due, retryAt)) { arm(); return; }
    const request = pending = new AbortController();
    const before = heard;
    const response = await lyssnaRequest(presencePath, { method: "POST", waitForInstall: true, signal: request.signal })
      .catch(ignoreFailure);
    const result = response?.ok && !response.headers.has("Lyssna-Presence")
      ? await response.json().catch(ignoreFailure) as { counted?: boolean } | undefined : undefined;
    if (pending !== request) return;
    pending = undefined;
    if (!ownsPresence() || suspended) return;
    if (response?.status === 429) {
      const wait = retryAfterMs(response.headers.get("Retry-After")) ?? 0;
      retryAt = Date.now() + Math.max(minute, wait);
    }
    if (heard !== before) { arm(); return; }
    if (response && response.status !== 429 && response.status < 500) {
      // When the initial hello lacks the header, the startup timer still runs at its default deadline.
      due = result?.counted === true && Date.now() < firstIdleDeadline ? firstIdleDeadline : Infinity;
      arm();
      return;
    }
    retryAt = Math.max(retryAt, Date.now() + minute);
    if (!retried) {
      retried = true;
      arm();
    }
  }

  function suspend() {
    if (suspended) return;
    suspended = true;
    window.clearTimeout(timer);
    pending?.abort();
    pending = undefined;
    if (ownsPresence()) leaveLyssnaPresence();
  }

  function wake() {
    if (!document.hidden) arm();
  }

  function restore() {
    if (suspended) {
      suspended = false;
      due = Date.now();
      firstIdleDeadline = due + defaultIdleWait;
      retried = false;
    }
    arm();
  }

  window.addEventListener("pagehide", suspend);
  window.addEventListener("pageshow", restore);
  window.addEventListener("online", arm);
  window.addEventListener("focus", wake);
  const stopVisibility = onVisibilityChange(wake);
  void ping();
  return () => {
    suspend();
    if (ownsPresence()) delete runtime[ownerKey];
    unwatch();
    window.removeEventListener("pagehide", suspend);
    window.removeEventListener("pageshow", restore);
    window.removeEventListener("online", arm);
    window.removeEventListener("focus", wake);
    stopVisibility();
  };
}
