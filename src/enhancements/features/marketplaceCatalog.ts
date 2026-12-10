import type { Host } from "../../host";
import { getSettings, subscribeSettings } from "../config";

const blacklist = "https://raw.githubusercontent.com/spicetify/marketplace/main/resources/blacklist.json";
const topics = new Set(["topic:spicetify-extensions", "topic:spicetify-themes", "topic:spicetify-apps"]);
const manifest = /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/.+\/manifest\.json$/;
const marketplaceScript = /\/(?:extensions\/marketplace\/extension\.js|spicetify-routes-marketplace(?:\/|[.-]))/;

function isCatalogFetch(input: RequestInfo | URL) {
  const url = URL.parse(typeof input === "object" && "url" in input ? input.url : input);
  return url?.href === blacklist || (url?.origin === "https://api.github.com" && url.pathname === "/search/repositories" &&
    topics.has(url.searchParams.get("q") ?? "") && marketplaceScript.test(new Error().stack ?? ""));
}

export function deferMarketplaceCatalog(host: Host) {
  const fetch = window.fetch;
  const workers = window.Worker?.prototype;
  const postMessage = workers?.postMessage;
  const waiting = new Set<() => void>();

  function shouldDefer() {
    const settings = getSettings();
    return settings.enhanceSpotifyPerformance && settings.deferMarketplaceCatalog &&
      !/^\/(?:app\/)?marketplace(?:[/?#]|$)/i.test(host.viewLocation() ?? window.location.pathname);
  }

  function flush() {
    for (const resume of waiting) resume();
    waiting.clear();
  }

  const resumeIfAllowed = () => { if (waiting.size && !shouldDefer()) flush(); };
  const unwatch = host.watchViewSwitch(resumeIfAllowed);
  const unsubscribe = subscribeSettings(resumeIfAllowed);

  function fetchWhenOpened(input: RequestInfo | URL, options?: RequestInit): Promise<Response> {
    if (!isCatalogFetch(input) || !shouldDefer()) return fetch.call(window, input, options);
    const signal = options?.signal ?? (input instanceof Request ? input.signal : undefined);
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(signal.reason); return; }
      const abort = () => { waiting.delete(resume); reject(signal?.reason); };
      const resume = () => {
        signal?.removeEventListener("abort", abort);
        resolve(fetch.call(window, input, options));
      };
      waiting.add(resume);
      signal?.addEventListener("abort", abort, { once: true });
    });
  }

  function postWhenOpened(this: Worker, ...args: [message: unknown, options?: Transferable[] | StructuredSerializeOptions]) {
    const [message] = args;
    const send = () => Reflect.apply(postMessage!, this, args);
    // Marketplace's catalog worker accepts a single GitHub manifest URL. Gate the handoff too,
    // since Marketplace may have started its repository search before loading Lyssna.
    if (args.length === 1 && typeof message === "string" && manifest.test(message) &&
      shouldDefer() && marketplaceScript.test(new Error().stack ?? "")) waiting.add(send);
    else send();
  }

  window.fetch = fetchWhenOpened;
  if (workers) workers.postMessage = postWhenOpened;
  return () => {
    unwatch();
    unsubscribe();
    if (window.fetch === fetchWhenOpened) window.fetch = fetch;
    if (workers && postMessage && workers.postMessage === postWhenOpened) workers.postMessage = postMessage;
    flush();
  };
}
