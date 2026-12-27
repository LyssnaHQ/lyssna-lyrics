import { isString } from "../../value-types";
import { onAbort } from "../../listen";
import type { Host } from "../../host";
import { getSettings, subscribeSettings } from "../config";
import { limitMarketplacePages } from "./marketplacePaging";
import { createMarketplaceIndex, marketplaceSearchResponse, marketplaceTopic, type MarketplaceIndex } from "./marketplaceIndex";

const blacklist = "https://raw.githubusercontent.com/spicetify/marketplace/main/resources/blacklist.json";
const snippets = "https://raw.githubusercontent.com/spicetify/marketplace/main/resources/snippets.json";
const manifest = /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/.+\/manifest\.json$/;
const marketplaceStartup = /\/extensions\/marketplace\/extension\.js/;
const marketplaceScript = /\/(?:extensions\/marketplace\/extension\.js|spicetify-routes-marketplace(?:\/|[.-])|marketplace\/index\.js)/;

function catalogRequest(input: RequestInfo | URL) {
  const url = URL.parse(typeof input === "object" && "url" in input ? input.url : input);
  if (url?.href === blacklist || url?.href === snippets || (url?.origin === "https://api.github.com" &&
    url.pathname === "/search/repositories" && marketplaceTopic(url.searchParams.get("q")))) return url;
}

export function deferMarketplaceCatalog(host: Host) {
  const fetch = window.fetch;
  const workers = window.Worker?.prototype;
  const postMessage = workers?.postMessage;
  const readIndex = createMarketplaceIndex(fetch);
  const waiting = new Map<() => void, boolean>();
  let footer: HTMLElement | null = null;
  let restorePages: (() => void) | undefined;
  let searchIndex: MarketplaceIndex | undefined;

  const enabled = () => {
    const { enhanceSpotifyPerformance, deferMarketplaceCatalog } = getSettings();
    return enhanceSpotifyPerformance && deferMarketplaceCatalog;
  };
  function marketplaceOpen() {
    return /^\/(?:app\/)?marketplace(?:[/?#]|$)/i.test(host.viewLocation() ?? window.location.pathname);
  }

  function syncPages() {
    const open = marketplaceOpen();
    if (open && footer?.isConnected && restorePages) return;
    const next = open ? document.querySelector<HTMLElement>(".marketplace-footer") : null;
    if (next === footer) return;
    restorePages?.();
    footer = next;
    restorePages = next ? limitMarketplacePages(next, enabled, readIndex, (index, load) => {
      searchIndex = index;
      try { return load(); }
      finally { searchIndex = undefined; }
    }) : undefined;
  }

  const observePages = new MutationObserver(syncPages);
  function sync() {
    const open = marketplaceOpen();
    const limit = enabled();
    for (const [resume, startup] of waiting) {
      if (limit && (startup || !open)) continue;
      waiting.delete(resume);
      resume();
    }
    observePages.disconnect();
    if (open) observePages.observe(document.body, { childList: true, subtree: true });
    syncPages();
  }
  const unwatch = host.watchViewSwitch(sync);
  const unsubscribe = subscribeSettings(sync);
  sync();

  function fetchWhenOpened(input: RequestInfo | URL, options?: RequestInit): Promise<Response> {
    const url = catalogRequest(input);
    if (!url || !enabled()) return fetch.call(window, input, options);
    const stack = new Error().stack ?? "";
    const startup = marketplaceStartup.test(stack);
    if (!startup && marketplaceOpen()) {
      if (url.href === blacklist || url.href === snippets) return readIndex().then(index =>
        index ? Response.json(url.href === blacklist ? index.blacklist : index.snippets) : fetch.call(window, input, options));
      const search = searchIndex && marketplaceSearchResponse(searchIndex, url);
      return search ? Promise.resolve(search) : fetch.call(window, input, options);
    }
    // The opened page has its own catalog loader. Running the startup preload too would fetch the full catalog twice.
    if (!startup && !marketplaceScript.test(stack)) return fetch.call(window, input, options);
    const signal = options?.signal ?? (input instanceof Request ? input.signal : undefined);
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(signal.reason); return; }
      const abort = () => { waiting.delete(resume); reject(signal?.reason); };
      const resume = () => {
        removeAbort();
        resolve(fetch.call(window, input, options));
      };
      waiting.set(resume, startup);
      const removeAbort = onAbort(signal, abort);
    });
  }

  function postWhenOpened(this: Worker, ...args: [message: unknown, options?: Transferable[] | StructuredSerializeOptions]) {
    const [message] = args;
    const send = () => Reflect.apply(postMessage!, this, args);
    // Marketplace's catalog worker accepts a single GitHub manifest URL. Gate the handoff too,
    // since Marketplace may have started its repository search before loading Lyssna.
    if (args.length === 1 && isString(message) && manifest.test(message) && enabled()) {
      const stack = new Error().stack ?? "";
      const startup = marketplaceStartup.test(stack);
      if (startup || (!marketplaceOpen() && marketplaceScript.test(stack))) {
        waiting.set(send, startup);
        return;
      }
    }
    send();
  }

  window.fetch = fetchWhenOpened;
  if (workers) workers.postMessage = postWhenOpened;
  return () => {
    unwatch();
    unsubscribe();
    observePages.disconnect();
    restorePages?.();
    if (window.fetch === fetchWhenOpened) window.fetch = fetch;
    if (workers && postMessage && workers.postMessage === postWhenOpened) workers.postMessage = postMessage;
    for (const resume of waiting.keys()) resume();
    waiting.clear();
  };
}
