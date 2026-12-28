import { newsDate } from "./news-date";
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
type FeedItem = {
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
  const unseen: string[] = [];
  for (const item of feed.items) if (item.id && item.state?.state === "NEW") unseen.push(item.id);
  return {
    items: feed.items,
    unseen,
    next: isNumber(next) && next > offset ? next : undefined,
  };
}

export type Release = {
  uri: string; path: string; title: string; byline?: string; artists: { uri?: string; name?: string }[]; cover?: string;
  kind: string; date?: string; fresh: boolean; playable: boolean;
};

export function release(item: FeedItem): Release | undefined {
  const content = item.content?.data;
  const match = /^spotify:(album|episode):([\da-z]{22})$/i.exec(content?.uri ?? "");
  if (!match || !content?.uri || !content.name) return;
  const music = content.__typename === "Album" && match[1] === "album";
  const podcast = content.__typename === "Episode" && match[1] === "episode";
  if (!music && !podcast) return;
  const sources = content.coverArt?.sources?.length ? content.coverArt.sources : content.podcastV2?.data?.coverArt?.sources;
  const cover = sources?.find(image => (image.width ?? 0) >= 112)?.url ?? sources?.[0]?.url;
  const seen = Date.parse(item.state?.timestamp?.isoString ?? "");
  return {
    uri: content.uri, path: `/${match[1]}/${match[2]}`, title: content.name, cover,
    byline: podcast ? content.podcastV2?.data?.name : undefined,
    artists: (content.artists?.items ?? []).map(artist => ({ uri: artist.uri, name: artist.profile?.name })),
    kind: podcast ? "Episode" : content.albumType === "SINGLE" ? "Single" : content.albumType === "EP" ? "EP" : content.albumType === "COMPILATION" ? "Compilation" : "Album",
    date: newsDate(content.date?.isoString ?? content.releaseDate?.isoString ?? item.timestamp?.isoString),
    fresh: Number.isFinite(seen) ? Date.now() - seen <= 3_600_000 : item.state?.state === "NEW",
    playable: content.playability?.playable !== false,
  };
}
