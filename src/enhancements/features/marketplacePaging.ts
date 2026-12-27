import { isBoolean, isString } from "../../value-types";
import { subscribeSettings } from "../config";
import { readMarketplaceCard, type MarketplaceIndex, type MarketplaceRepository } from "./marketplaceIndex";

const batchSize = 20;
const catalogTabs = new Map<string, keyof MarketplaceIndex["repositories"]>([
  ["Extensions", "spicetify-extensions"], ["Themes", "spicetify-themes"], ["Apps", "spicetify-apps"],
]);

type MarketplaceCard = { props: { item: { title: string; user?: string; authors?: { name: string }[]; tags?: string[] } } };

type MarketplaceGrid = {
  CONFIG: { activeTab: string; visual: { showArchived?: boolean } };
  requestId: number;
  requestPage: number;
  endOfList: boolean;
  state: { rest: boolean; searchValue: string };
  cardList: MarketplaceCard[];
  render(): unknown;
  setState(state: { rest: boolean; endOfList?: boolean }, afterCommit?: () => void): void;
  isStaleRequest(id: number): boolean;
  loadAmount(id: number, amount?: number): Promise<void>;
  loadPage(id: number): Promise<number>;
  fetchRepoCards(id: number, repos: MarketplaceRepository[], fetch: (repo: MarketplaceRepository) => Promise<unknown>): Promise<unknown[]>;
};

type Fiber = { stateNode?: Partial<MarketplaceGrid>; return?: Fiber };

function findGrid(footer: HTMLElement) {
  const fields = footer as unknown as Record<string, unknown>;
  const key = Object.keys(fields).find(name => name.startsWith("__reactFiber$"));
  for (let fiber = key ? fields[key] as Fiber : undefined; fiber; fiber = fiber.return) {
    const grid = fiber.stateNode;
    if (grid?.CONFIG?.visual && typeof grid.loadAmount === "function" && typeof grid.loadPage === "function" &&
      typeof grid.fetchRepoCards === "function" && typeof grid.isStaleRequest === "function" &&
      typeof grid.render === "function" && typeof grid.setState === "function" &&
      isBoolean(grid.state?.rest) && isString(grid.state.searchValue) &&
      Array.isArray(grid.cardList)) return grid as MarketplaceGrid;
  }
}

// One match past the visible page is enough to decide whether to load more.
function matchingCards(grid: MarketplaceGrid, limit: number) {
  const search = grid.state.searchValue.trim();
  if (!search) return grid.cardList;
  const query = search.toLowerCase();
  const matches = (text?: string) => text?.toLowerCase().includes(query);
  const byAuthor = (author: { name: string }) => matches(author.name);
  function matchesCard({ props: { item } }: MarketplaceCard) {
    if (matches(item.title) || matches(item.user) || item.authors?.some(byAuthor)) return true;
    if (item.tags) for (const tag of item.tags) if (matches(tag)) return true;
    return false;
  }
  const cards: MarketplaceCard[] = [];
  for (const card of grid.cardList) {
    if (!card || !matchesCard(card)) continue;
    cards.push(card);
    if (cards.length > limit) break;
  }
  return cards;
}

export function limitMarketplacePages(footer: HTMLElement, enabled: () => boolean,
  readIndex: () => Promise<MarketplaceIndex | undefined>, loadIndexedPage: (index: MarketplaceIndex, load: () => Promise<number>) => Promise<number>) {
  const grid = findGrid(footer);
  if (!grid) return;
  const loadAmount = grid.loadAmount;
  const fetchRepoCards = grid.fetchRepoCards;
  const render = grid.render;
  const input = footer.parentElement?.querySelector<HTMLInputElement>(".marketplace-header .searchbar-bar");
  let batch: { id: number; page: number; start: number; end: number; hasMore: boolean } | undefined;
  let indexed: { id: number; repos: MarketplaceRepository[]; limit: number } | undefined;
  let fallbackId: number | undefined;
  let loading: number | undefined;
  let stopped = false;
  let inputFrame = 0;

  const currentIndex = () => indexed?.id === grid.requestId ? indexed : undefined;
  const autoLoad = () => enabled() && catalogTabs.has(grid.CONFIG.activeTab);
  const ready = () => {
    if (stopped || !footer.isConnected || grid.requestId <= 0 || !grid.state.rest || loading !== undefined || !autoLoad()) return false;
    const current = currentIndex();
    return current ? matchingCards(grid, current.limit).length > current.limit : !grid.endOfList && !grid.state.searchValue.trim();
  };
  const observer = new IntersectionObserver(entries => {
    if (ready() && entries.some(entry => entry.isIntersecting)) void grid.loadAmount(grid.requestId);
  });
  function watchFooter() {
    if (stopped) return;
    footer.toggleAttribute("data-lyssna-marketplace-auto-load", autoLoad());
    observer.disconnect();
    if (ready()) observer.observe(footer);
  }

  function onSearch() {
    const current = currentIndex();
    if (current) current.limit = batchSize;
    window.cancelAnimationFrame(inputFrame);
    inputFrame = window.requestAnimationFrame(watchFooter);
  }

  const renderPage: MarketplaceGrid["render"] = function (this: MarketplaceGrid) {
    const current = currentIndex();
    if (!current) return render.call(this);
    const all = this.cardList;
    this.cardList = matchingCards(this, current.limit).slice(0, current.limit);
    try { return render.call(this); }
    finally { this.cardList = all; }
  };

  const fetchBatch: MarketplaceGrid["fetchRepoCards"] = async function (this: MarketplaceGrid, id, repos, fetch) {
    const current = currentIndex();
    if (current?.id === id && loading === id) {
      const cards: unknown[] = [];
      for (let offset = 0; offset < current.repos.length && !stopped && !this.isStaleRequest(id); offset += 100) {
        const page = current.repos.slice(offset, offset + 100);
        cards.push(...await fetchRepoCards.call(this, id, page, repo => readMarketplaceCard(repo, fetch)));
        // Yield between groups of synchronous manifest reads so the Marketplace stays responsive.
        if (offset + page.length < current.repos.length) await new Promise(resolve => window.setTimeout(resolve, 0));
      }
      return cards;
    }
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
    const current = currentIndex();
    if (current) {
      if (matchingCards(this, current.limit).length <= current.limit) return;
      current.limit += batchSize;
      this.setState({ rest: true }, watchFooter);
      return;
    }
    const page = this.requestPage;
    if (batch?.id !== id || batch.page !== page) batch = undefined;
    if (!catalogTabs.has(this.CONFIG.activeTab) || (!enabled() && !batch)) {
      await loadAmount.call(this, id, amount);
      if (!stopped && !this.isStaleRequest(id) && autoLoad()) this.setState({ rest: true }, watchFooter);
      return;
    }
    if (fallbackId === id && this.state.searchValue.trim()) return;
    const nextBatch = { id, page, start: batch?.end ?? 0, end: 0, hasMore: false };
    batch = nextBatch;
    loading = id;
    this.setState({ rest: false });
    try {
      const topic = catalogTabs.get(this.CONFIG.activeTab);
      const index = !nextBatch.start && topic && enabled() ? await readIndex() : undefined;
      if (stopped || this.isStaleRequest(id)) return;
      if (topic && index && enabled()) {
        const repos = index.repositories[topic].filter(repo => repo.manifest.length && (this.CONFIG.visual.showArchived || !repo.archived));
        indexed = { id, repos, limit: batchSize };
        this.cardList = [];
        this.requestPage = 0;
        await loadIndexedPage(index, () => this.loadPage(id));
        if (stopped || this.isStaleRequest(id)) return;
        this.endOfList = this.cardList.length <= batchSize;
        loading = undefined;
        this.setState({ rest: true, endOfList: this.endOfList }, watchFooter);
        return;
      }
      const nextPage = await this.loadPage(id);
      if (stopped || this.isStaleRequest(id)) return;
      fallbackId = id;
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
  grid.render = renderPage;
  input?.addEventListener("input", onSearch);
  const unsubscribe = subscribeSettings(watchFooter);
  watchFooter();
  return () => {
    stopped = true;
    unsubscribe();
    input?.removeEventListener("input", onSearch);
    window.cancelAnimationFrame(inputFrame);
    observer.disconnect();
    footer.removeAttribute("data-lyssna-marketplace-auto-load");
    if (grid.loadAmount === loadBatch) grid.loadAmount = loadAmount;
    if (grid.fetchRepoCards === fetchBatch) grid.fetchRepoCards = fetchRepoCards;
    if (grid.render === renderPage) grid.render = render;
  };
}
