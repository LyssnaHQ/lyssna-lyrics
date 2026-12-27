import { isNumber } from "./value-types";
import type { Host } from "./host";

export type Filter = "all" | "ALBUM" | "EPISODE";
type Image = { url: string; width?: number };
type Artist = { uri?: string; profile?: { name?: string } };
type Content = {
  __typename?: string;
  uri?: string;
  name?: string;
  albumType?: string;
  artists?: { items?: Artist[] };
  coverArt?: { sources?: Image[] };
  date?: { isoString?: string };
  releaseDate?: { isoString?: string };
  podcastV2?: { data?: { name?: string; coverArt?: { sources?: Image[] } } };
  playability?: { playable?: boolean };
};
export type FeedItem = {
  id?: string;
  content?: { data?: Content };
  state?: { state?: string; timestamp?: { isoString?: string } };
  timestamp?: { isoString?: string };
};
type Feed = {
  items?: FeedItem[];
  pagingInfo?: { nextOffset?: number | null };
};

export async function releasePage(host: Host, offset: number, filter: Filter = "all", limit = 24) {
  const response = await host.whatsNew(offset, filter === "all" ? undefined : filter, limit) as { data?: { whatsNewFeedItems?: Feed } };
  const feed = response.data?.whatsNewFeedItems;
  if (!Array.isArray(feed?.items)) throw new Error("Spotify returned no feed.");
  const next = feed.pagingInfo?.nextOffset;
  return {
    items: feed.items,
    unseen: feed.items.flatMap(item => item.id && item.state?.state === "NEW" ? [item.id] : []),
    next: isNumber(next) && next > offset ? next : undefined,
  };
}
