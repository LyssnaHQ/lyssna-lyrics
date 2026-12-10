const batchSize = 20;
const catalogTabs = new Set(["Extensions", "Themes", "Apps"]);

type MarketplaceGrid = {
  CONFIG: { activeTab: string };
  requestId: number;
  requestPage: number;
  endOfList: boolean;
  cardList: unknown[];
  setState(state: { rest: boolean; endOfList?: boolean }): void;
  isStaleRequest(id: number): boolean;
  loadAmount(id: number, amount?: number): Promise<void>;
  loadPage(id: number): Promise<number>;
  fetchRepoCards(id: number, repos: unknown[], fetch: (repo: unknown) => Promise<unknown>): Promise<unknown[]>;
};

type Fiber = { stateNode?: Partial<MarketplaceGrid>; return?: Fiber };

function findGrid(footer: HTMLElement) {
  const fields = footer as unknown as Record<string, unknown>;
  const key = Object.keys(fields).find(name => name.startsWith("__reactFiber$"));
  for (let fiber = key ? fields[key] as Fiber : undefined; fiber; fiber = fiber.return) {
    const grid = fiber.stateNode;
    if (grid?.CONFIG && typeof grid.loadAmount === "function" && typeof grid.loadPage === "function" &&
      typeof grid.fetchRepoCards === "function" && typeof grid.isStaleRequest === "function" &&
      typeof grid.setState === "function" && Array.isArray(grid.cardList)) return grid as MarketplaceGrid;
  }
}

export function limitMarketplacePages(footer: HTMLElement, enabled: () => boolean) {
  const grid = findGrid(footer);
  if (!grid) return;
  const loadAmount = grid.loadAmount;
  const fetchRepoCards = grid.fetchRepoCards;
  let batch: { id: number; page: number; start: number; end: number; hasMore: boolean } | undefined;
  let loading: number | undefined;
  let stopped = false;
  let moreButton: HTMLButtonElement | undefined;

  const fetchBatch: MarketplaceGrid["fetchRepoCards"] = function (this: MarketplaceGrid, id, repos, fetch) {
    if (batch?.id !== id || loading !== id) return fetchRepoCards.call(this, id, repos, fetch);
    // Slice after Marketplace filters its cached GitHub results, so browsing a page does not repeat the search.
    batch.end = enabled() ? batch.start + batchSize : repos.length;
    batch.hasMore = batch.end < repos.length;
    return fetchRepoCards.call(this, id, repos.slice(batch.start, batch.end), fetch);
  };

  const loadBatch: MarketplaceGrid["loadAmount"] = async function (this: MarketplaceGrid, id, amount) {
    if (loading === id || this.isStaleRequest(id)) return;
    moreButton?.remove();
    const page = this.requestPage;
    if (batch?.id !== id || batch.page !== page) batch = undefined;
    if (!catalogTabs.has(this.CONFIG.activeTab) || (!enabled() && !batch)) return loadAmount.call(this, id, amount);
    const nextBatch = { id, page, start: batch?.end ?? 0, end: 0, hasMore: false };
    batch = nextBatch;
    loading = id;
    this.setState({ rest: false });
    try {
      const nextPage = await this.loadPage(id);
      if (stopped || this.isStaleRequest(id)) return;
      // Keep the same GitHub page until all of its result batches have been used.
      this.requestPage = nextBatch.hasMore ? page : nextPage;
      if (!nextBatch.hasMore) batch = undefined;
      const hasMore = nextBatch.hasMore || nextPage > 0;
      this.endOfList = !hasMore;
      this.setState({ rest: true, endOfList: !hasMore });
      if (hasMore && !this.cardList.length) {
        // Marketplace shows its spinner in place of Load more when a batch contains no valid cards.
        moreButton ??= footer.ownerDocument.createElement("button");
        moreButton.type = "button";
        moreButton.className = "lyssna-marketplace-more";
        moreButton.textContent = "Load more";
        moreButton.onclick = () => { void grid.loadAmount(grid.requestId); };
        footer.append(moreButton);
      }
    } finally {
      if (loading === id) loading = undefined;
    }
  };

  grid.fetchRepoCards = fetchBatch;
  grid.loadAmount = loadBatch;
  return () => {
    stopped = true;
    moreButton?.remove();
    if (grid.loadAmount === loadBatch) grid.loadAmount = loadAmount;
    if (grid.fetchRepoCards === fetchBatch) grid.fetchRepoCards = fetchRepoCards;
  };
}
