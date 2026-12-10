const catalogUrl = "https://ipixelgalaxy.com/lyssna-plugin/rewrite/v1.0/marketplace-catalog.json.gz";
const maxCatalogAge = 14 * 24 * 60 * 60 * 1000;
const topics = ["spicetify-extensions", "spicetify-themes", "spicetify-apps"] as const;
type Topic = (typeof topics)[number];

export type MarketplaceRepository = {
  full_name: string;
  description: string | null;
  html_url: string;
  contents_url: string;
  default_branch: string;
  stargazers_count: number;
  archived: boolean;
  created_at: string;
  pushed_at: string;
  updated_at: string;
  manifest: unknown[];
};

export type MarketplaceIndex = {
  protocol: 1;
  generatedAt: string;
  repositories: Record<Topic, MarketplaceRepository[]>;
  blacklist: { repos: string[] };
  snippets: unknown[];
};

export function marketplaceTopic(query: string | null | undefined) {
  return topics.find(topic => query === `topic:${topic}`);
}

export function createMarketplaceIndex(fetch: typeof window.fetch) {
  let request: Promise<MarketplaceIndex | undefined> | undefined;
  return () => request ??= (async () => {
    try {
      const response = await fetch.call(window, catalogUrl, {
        credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return;
      const bytes = new Uint8Array(await response.arrayBuffer());
      const index: MarketplaceIndex = bytes[0] === 0x1f && bytes[1] === 0x8b
        ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).json()
        : JSON.parse(new TextDecoder().decode(bytes));
      const generated = Date.parse(index?.generatedAt);
      if (index?.protocol === 1 && Number.isFinite(generated) && Date.now() - generated < maxCatalogAge &&
        topics.every(topic => Array.isArray(index.repositories?.[topic])) &&
        Array.isArray(index.blacklist?.repos) && Array.isArray(index.snippets)) return index;
    } catch { /* Marketplace can still open through its normal catalog. */ }
  })();
}

export function marketplaceSearchResponse(index: MarketplaceIndex, url: URL) {
  const topic = marketplaceTopic(url.searchParams.get("q"));
  if (!topic) return;
  const rows = index.repositories[topic];
  return Response.json({ total_count: rows.length, items: rows.slice(0, 100).map(({ manifest, ...repo }) => repo) });
}

/** Marketplace's own card loader reads and validates cached manifest JSON before its first await. */
export function readMarketplaceCard(repo: MarketplaceRepository, read: (repo: MarketplaceRepository) => Promise<unknown>) {
  const key = repo.full_name.replace("/", "-");
  let previous: string | null;
  try {
    previous = sessionStorage.getItem(key);
    sessionStorage.setItem(key, JSON.stringify(repo.manifest));
  } catch { return read(repo); }
  try { return read(repo); }
  finally {
    if (previous === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, previous);
  }
}
