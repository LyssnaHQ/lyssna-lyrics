import { subscribeSettings } from "../config";

const batchSize = 20;
const catalogTabs = new Set(["Extensions", "Themes", "Apps"]);

type MarketplaceGrid = {
  CONFIG: { activeTab: string };
  requestId: number;
  requestPage: number;
  endOfList: boolean;
  state: { rest: boolean };
  cardList: unknown[];
  setState(state: { rest: boolean; endOfList?: boolean }, afterCommit?: () => void): void;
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
      typeof grid.setState === "function" && typeof grid.state?.rest === "boolean" &&
      Array.isArray(grid.cardList)) return grid as MarketplaceGrid;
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

  const autoLoad = () => enabled() && catalogTabs.has(grid.CONFIG.activeTab);
  const ready = () => !stopped && footer.isConnected && grid.requestId > 0 && grid.state.rest &&
    loading === undefined && !grid.endOfList && autoLoad();
  const observer = new IntersectionObserver(entries => {
    if (ready() && entries.some(entry => entry.isIntersecting)) void grid.loadAmount(grid.requestId);
  });
  function watchFooter() {
    if (stopped) return;
    footer.toggleAttribute("data-lyssna-marketplace-auto-load", autoLoad());
    observer.disconnect();
    if (ready()) observer.observe(footer);
  }

  const fetchBatch: MarketplaceGrid["fetchRepoCards"] = function (this: MarketplaceGrid, id, repos, fetch) {
    if (batch?.id !== id || loading !== id) return fetchRepoCards.call(this, id, repos, fetch);
    // Slice after Marketplace filters its cached GitHub results, so browsing a page does not repeat the search.
    batch.end = enabled() ? batch.start + batchSize : repos.length;
    batch.hasMore = batch.end < repos.length;
    return fetchRepoCards.call(this, id, repos.slice(batch.start, batch.end), fetch);
  };

  const loadBatch: MarketplaceGrid["loadAmount"] = async function (this: MarketplaceGrid, id, amount) {
    if (loading === id || this.isStaleRequest(id)) return;
    observer.disconnect();
    footer.toggleAttribute("data-lyssna-marketplace-auto-load", autoLoad());
    const page = this.requestPage;
    if (batch?.id !== id || batch.page !== page) batch = undefined;
    if (!catalogTabs.has(this.CONFIG.activeTab) || (!enabled() && !batch)) {
      await loadAmount.call(this, id, amount);
      if (!stopped && !this.isStaleRequest(id) && autoLoad()) this.setState({ rest: true }, watchFooter);
      return;
    }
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
      loading = undefined;
      // Recheck after the cards move the footer, including when a batch adds no visible cards.
      this.setState({ rest: true, endOfList: !hasMore }, watchFooter);
    } finally {
      if (loading === id) loading = undefined;
    }
  };

  grid.fetchRepoCards = fetchBatch;
  grid.loadAmount = loadBatch;
  const unsubscribe = subscribeSettings(watchFooter);
  watchFooter();
  return () => {
    stopped = true;
    unsubscribe();
    observer.disconnect();
    footer.removeAttribute("data-lyssna-marketplace-auto-load");
    if (grid.loadAmount === loadBatch) grid.loadAmount = loadAmount;
    if (grid.fetchRepoCards === fetchBatch) grid.fetchRepoCards = fetchRepoCards;
  };
}
