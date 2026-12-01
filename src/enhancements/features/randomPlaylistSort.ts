import { spicetify, spotikit, type Host } from "../../host";
import { getSetting, subscribeSettings } from "../config";
import { useVisibleEncoreMenuOrder } from "../dom";
import { rowProps } from "./unavailableTrackMenu";

type Sort = { field: string; order: string; lyssnaRandomSeed?: number };
type Query = { sort?: Sort; offset?: number; limit?: number; [key: string]: unknown };
type Track = { uri?: string; uid?: string; isPlayable?: boolean; isBanned?: boolean; is19PlusOnly?: boolean; metadata?: Record<string, string> };
type Rows = Record<string, unknown> & { totalLength: number };
type PlaylistEntry = Track | null | undefined;
type LegacyRows = Rows & { items: PlaylistEntry[]; mayHaveMore?: boolean };
type ListRows = Rows & { data: PlaylistEntry[] };
type PlaylistAPI = {
  getContents(uri: string, query?: Query): Promise<LegacyRows>;
  getPlaylist(uri: string, metadata?: unknown, query?: Query): Promise<{ contents: LegacyRows } & Record<string, unknown>>;
};
type ListAPI = {
  getListContents(uri: string, query?: Query): Promise<ListRows>;
  getList(uri: string, metadata?: unknown, query?: Query): Promise<{ items: ListRows } & Record<string, unknown>>;
};
type PlayOptions = Record<string, unknown> & { skipTo?: { uri?: string; uid?: string; index?: number } };
type PlayerAPI = {
  play(source: { uri: string; playlistQueryOptions?: Query; [key: string]: unknown }, origin: Record<string, unknown>, options?: PlayOptions): Promise<unknown>;
};
type SortControl = { sortState?: Sort | null; setSortState(sort: Sort): void };

const playlistUri = /^spotify:playlist:([A-Za-z0-9]{22})$/;
const playlistPath = /^\/playlist\/([A-Za-z0-9]{22})(?:[?#]|$)/;
const triggerSelector = 'button[aria-controls^="sortboxlist-"]';
const randomRow = "data-lyssna-random-option";
const randomActive = "data-lyssna-random-sort";
const randomNumber = () => crypto.getRandomValues(new Uint32Array(1))[0];

function orderKey(seed: number, item: PlaylistEntry, index: number) {
  let hash = 2166136261 ^ seed;
  for (const character of item?.uid || (item?.uri ?? "") + ":" + index) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

function sortControl(trigger: HTMLElement) {
  for (const props of rowProps(trigger, 75)) {
    const value = props.value as SortControl | undefined;
    if (value && typeof value.setSortState === "function" && Object.hasOwn(value, "sortState")) return value;
  }
}

export function startRandomPlaylistSort(host: Host) {
  const spotify = spicetify();
  const platform = spotikit()?.Platform ?? spotify?.Platform;
  const playlists = platform?.PlaylistAPI as PlaylistAPI | undefined;
  const lists = platform?.ListPlatformAPI as ListAPI | undefined;
  const player = (platform?.PlayerAPI ?? spotify?.Player.origin) as PlayerAPI | undefined;
  if (!playlists?.getContents || !playlists?.getPlaylist || !player?.play) return;

  const readContents = playlists.getContents.bind(playlists);
  const readPlaylist = playlists.getPlaylist.bind(playlists);
  const play = player.play.bind(player);
  const launchSeed = randomNumber();
  const snapshots = new Map<string, { expires: number; pending: Promise<Rows> }>();
  let frame = 0;
  let trigger: HTMLButtonElement | undefined;
  let triggerLabel: string | null = null;

  const enabled = () => getSetting("randomPlaylistSort");
  const random = (uri: string, query?: Query) =>
    playlistUri.test(uri) && enabled() && Number.isSafeInteger(query?.sort?.lyssnaRandomSeed);
  const nativeQuery = (query?: Query) => ({ ...query, sort: undefined });

  async function sortedPage<K extends "items" | "data", P extends Rows & Record<K, PlaylistEntry[]>>(
    uri: string, query: Query | undefined, key: K, reader: (uri: string, query?: Query) => Promise<P>,
  ): Promise<P> {
    if (!random(uri, query)) return reader(uri, query);
    const seed = launchSeed ^ query!.sort!.lyssnaRandomSeed!;
    const options = { ...nativeQuery(query), offset: 0, limit: -1 };
    const cacheKey = JSON.stringify([key, uri, seed, options]);
    let entry = snapshots.get(cacheKey);
    if (!entry || entry.expires <= Date.now()) {
      const pending = reader(uri, options).then(result => {
        if (result[key].length !== result.totalLength) throw new Error("Spotify returned an incomplete playlist.");
        const sorted = result[key].map((item, index) => ({ item, index, order: orderKey(seed, item, index) }))
          .sort((a, b) => a.order - b.order || a.index - b.index).map(({ item }) => item);
        const cached = snapshots.get(cacheKey);
        if (cached?.pending === pending) cached.expires = Date.now() + 5000;
        return { ...result, [key]: sorted };
      }).catch(error => {
        if (snapshots.get(cacheKey)?.pending === pending) snapshots.delete(cacheKey);
        throw error;
      });
      entry = { expires: Infinity, pending };
      snapshots.set(cacheKey, entry);
      if (snapshots.size > 6) snapshots.delete(snapshots.keys().next().value!);
    }
    const result = await entry.pending as P;
    const offset = query?.offset ?? 0;
    const limit = query?.limit ?? result.totalLength;
    const end = limit < 0 ? result.totalLength : offset + limit;
    return { ...result, [key]: result[key].slice(offset, end), offset, limit,
      ...(Object.hasOwn(result, "mayHaveMore") && { mayHaveMore: end < result.totalLength }) };
  }

  playlists.getContents = (uri, query) => sortedPage(uri, query, "items", readContents);
  playlists.getPlaylist = async (uri, metadata, query) => {
    if (!random(uri, query)) return readPlaylist(uri, metadata, query);
    const [playlist, contents] = await Promise.all([
      readPlaylist(uri, metadata, { ...nativeQuery(query), offset: 0, limit: 0 }),
      sortedPage(uri, query, "items", readContents),
    ]);
    return { ...playlist, contents };
  };
  if (lists?.getList && lists.getListContents) {
    const readList = lists.getList.bind(lists);
    const readListContents = lists.getListContents.bind(lists);
    lists.getListContents = (uri, query) => sortedPage(uri, query, "data", readListContents);
    lists.getList = async (uri, metadata, query) => {
      if (!random(uri, query)) return readList(uri, metadata, query);
      const [list, items] = await Promise.all([
        readList(uri, metadata, { ...nativeQuery(query), offset: 0, limit: 0 }),
        sortedPage(uri, query, "data", readListContents),
      ]);
      return { ...list, items };
    };
  }

  player.play = async (source, origin, options) => {
    const query = source.playlistQueryOptions;
    if (!random(source.uri, query)) return play(source, origin, options);
    try {
      const { items } = await sortedPage(source.uri, { ...query, offset: 0, limit: -1 }, "items", readContents);
      const target = options?.skipTo;
      const indexed = target?.index === undefined ? undefined : items[target.index];
      const selected = target?.uid ? items.find(item => item?.uid === target.uid)
        : target?.uri && indexed?.uri !== target.uri ? items.find(item => item?.uri === target.uri) : indexed;
      if (!selected && (target?.uid || target?.uri || target?.index !== undefined)) throw new Error("The selected track moved.");
      const playable = items.filter((item): item is Track & { uri: string } =>
        !!item?.uri && item.isPlayable !== false && !item.isBanned && !item.is19PlusOnly);
      const index = selected ? playable.findIndex(item => item === selected) : 0;
      if (index < 0 || !playable[index]) throw new Error("The selected track is unavailable.");
      const queue = playable.map((item, index) => ({
        uri: item.uri, uid: item.uid || "lyssna-" + index,
        metadata: item.uri.startsWith("spotify:local:") ? { ...item.metadata, is_local: "true" } : item.metadata,
      }));
      const { uri, uid } = queue[index];
      const playlist = playlistUri.exec(source.uri)![1];
      return await play({ uri: "spotify:trackset:Lyssna " + playlist + " " + crypto.randomUUID(), pages: [{ items: queue }] },
        { ...origin, viewURI: source.uri },
        { repeat: { off: 0, context: 1, track: 2 }[host.repeat()], ...options, shuffle: false, skipTo: { uri, uid, index } });
    } catch (error) {
      host.notifyError("Spotify couldn’t play the playlist in Random order.");
      throw error;
    }
  };

  function clearLabel() {
    if (!trigger?.hasAttribute(randomActive)) return;
    trigger.removeAttribute(randomActive);
    if (trigger.getAttribute("aria-label") === "Random") {
      if (triggerLabel === null) trigger.removeAttribute("aria-label");
      else trigger.setAttribute("aria-label", triggerLabel);
    }
  }

  function sync() {
    const playlist = playlistPath.exec(host.viewLocation() ?? "");
    const next = playlist ? host.mainView()?.querySelector<HTMLButtonElement>(triggerSelector) : undefined;
    if (trigger !== next) clearLabel();
    trigger = next ?? undefined;
    if (!trigger) return;
    const current = trigger;
    const sort = sortControl(current);
    const state = sort?.sortState;
    const selected = Number.isSafeInteger(state?.lyssnaRandomSeed);
    const available = enabled();
    if (selected && available) {
      if (current.getAttribute("aria-label") !== "Random") triggerLabel = current.getAttribute("aria-label");
      current.setAttribute(randomActive, "");
      current.setAttribute("aria-label", "Random");
    } else {
      clearLabel();
      if (selected && state && !available) sort?.setSortState({ field: state.field, order: state.order });
    }
    const menu = document.getElementById(current.getAttribute("aria-controls") ?? "");
    if (!menu || menu.getAttribute("role") !== "menu") return;
    const existing = menu.querySelector<HTMLButtonElement>("[" + randomRow + "]");
    if (!available || !sort) {
      existing?.remove();
      return;
    }
    const sectionEnd = menu.querySelectorAll(':scope > [data-encore-id="menuSectionHeader"]')[1] ?? null;
    const sortOptions = [...menu.children].slice(0, sectionEnd ? [...menu.children].indexOf(sectionEnd) : undefined)
      .filter(row => row.getAttribute("role") === "menuitemradio" && !row.hasAttribute(randomRow));
    const sample = sortOptions.find(row => row.getAttribute("aria-checked") === "false");
    if (!sample) return;
    for (const row of sortOptions) {
      if (selected && row.getAttribute("aria-checked") === "true") row.setAttribute("aria-checked", "false");
    }
    if (existing) {
      existing.setAttribute("aria-checked", String(selected));
      return;
    }
    const option = document.createElement("button");
    option.type = "button";
    option.className = sample.className;
    option.tabIndex = -1;
    option.setAttribute(randomRow, "");
    option.setAttribute("role", "menuitemradio");
    option.setAttribute("aria-checked", String(selected));
    option.textContent = "Random";
    option.addEventListener("click", () => {
      const controller = sortControl(current);
      if (!enabled() || !current.isConnected || !controller) return;
      const present = controller.sortState;
      current.click();
      controller.setSortState({ field: present?.field ?? "TITLE", order: present?.order ?? "ASC", lyssnaRandomSeed: randomNumber() });
      schedule();
    });
    useVisibleEncoreMenuOrder(menu);
    menu.insertBefore(option, sectionEnd);
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; sync(); });
  }
  const selector = triggerSelector + ', [role="menu"][id^="sortboxlist-"]';
  const observer = new MutationObserver(records => {
    if (!playlistPath.test(host.viewLocation() ?? "") && !trigger) return;
    if (records.some(record => record.type === "attributes" || record.target instanceof Element && record.target.closest(selector) ||
      [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element && (node.matches(selector) || node.querySelector(selector))))) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
  host.watchViewSwitch(schedule);
  subscribeSettings(schedule);
  schedule();
}
