import { ignoreFailure } from "./ignore-failure";
import { readLocalJson, writeLocalJson } from "./local-storage";
type LinkHost = { domain: string; blocked_paths: string[]; blocked_params: string[] };
type LinkPolicy = { version: string; hosts: LinkHost[] };

const storageKey = "lyssna-lyrics.review.link-policy";
const listeners = new Set<() => void>();
const stringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === "string");

function parsePolicy(value: unknown): LinkPolicy | undefined {
  const policy = value as Partial<LinkPolicy> | undefined;
  if (policy && typeof policy.version === "string" && policy.version && Array.isArray(policy.hosts) &&
      policy.hosts.every(host => host && typeof host.domain === "string" && host.domain &&
        stringList(host.blocked_paths) && stringList(host.blocked_params))) return policy as LinkPolicy;
}

function storedPolicy() {
  try { return parsePolicy(readLocalJson(storageKey)); }
  catch { return undefined; }
}

let policy: LinkPolicy | null | undefined;
let version: string | undefined;
let pending: Promise<void> | undefined;
let retryAt = 0;

export function currentReviewLinkPolicy() {
  if (policy === undefined) policy = storedPolicy() ?? null;
  return !version || version === policy?.version ? policy ?? undefined : undefined;
}

function refresh() {
  if (!listeners.size || currentReviewLinkPolicy() || pending || Date.now() < retryAt) return;
  const requestedVersion = version;
  const endpoint = new URL("https://api.lyssna.org/v1/link-policy");
  if (requestedVersion) endpoint.searchParams.set("v", requestedVersion);
  pending = fetch(endpoint, {
    cache: "no-cache", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(8_000),
  }).then(async response => {
    if (!response.ok) return;
    const next = parsePolicy(await response.json());
    if (!next || (version !== requestedVersion && next.version !== version)) return;
    policy = next;
    version = next.version;
    try { writeLocalJson(storageKey, next); } catch { /* The in-memory copy is usable. */ }
    listeners.forEach(listener => listener());
  }).catch(ignoreFailure).finally(() => {
    pending = undefined;
    if (!currentReviewLinkPolicy()) retryAt = Date.now() + 15_000;
    if (version !== requestedVersion && !currentReviewLinkPolicy()) {
      retryAt = 0;
      refresh();
    }
  });
}

export function observeReviewLinkPolicy(nextVersion: string | null) {
  if (!nextVersion) return;
  if (nextVersion !== version) {
    version = nextVersion;
    retryAt = 0;
    listeners.forEach(listener => listener());
  }
  refresh();
}

export function watchReviewLinkPolicy(listener: () => void) {
  listeners.add(listener);
  refresh();
  return () => { listeners.delete(listener); };
}

export function reviewLink(value: string, policy?: LinkPolicy) {
  const url = URL.parse(value);
  if (!policy || !url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
  const domain = url.hostname.toLowerCase().replace(/\.$/, "");
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* Match the URL's original path. */ }
  const parts: string[] = [];
  for (const part of path.toLowerCase().split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  const normalized = "/" + parts.join("/");
  let listed = false;
  for (const entry of policy.hosts) {
    if (domain !== entry.domain && !domain.endsWith(`.${entry.domain}`)) continue;
    listed = true;
    if (entry.blocked_paths.some(path => normalized === path || normalized.startsWith(`${path}/`))) return;
    if (entry.blocked_params.some(name => url.searchParams.getAll(name).some(value => /^(?:https?:|\/\/|https?%3a)/i.test(value)))) return;
  }
  if (listed) return url.href;
}
