import { readSettings, settingsEvent } from "../../settings";
import { matchRecordingRows, recordingKey, watchRecordingMatches } from "../../creator/recording-identity";
import { playlistContentsChanged } from "../../spotify-song";
import { listRecordedTracks, recordingPercent, savedAudioCleared, savedAudioUpdated, type RecordingUpdate } from "../../creator/captured-replay";
import { playbackIsLocal, requireLocalPlayback } from "../../spotify-connect";
import { sortedPlaylistContext, spicetify, spotikit, type Host } from "../../host";
import { getSetting, subscribeSettings } from "../config";
import { useVisibleEncoreMenuOrder } from "../dom";
import { rowProps, rowSelector } from "./unavailableTrackMenu";

type Sort = { field: string; order: string; lyssnaRandomSeed?: number; lyssnaRecorded?: "asc" | "desc"; lyssnaRecordingRevision?: number };
type Query = { sort?: Sort; offset?: number; limit?: number; [key: string]: unknown };
type Track = { duration?: number | { milliseconds?: number }; duration_ms?: number; uri?: string; uid?: string; isPlayable?: boolean; isBanned?: boolean; is19PlusOnly?: boolean; metadata?: Record<string, string> };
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
const inactiveSort = "data-lyssna-random-inactive-sort";
const playbackRow = "data-lyssna-random-playback-row";
const playbackButton = "data-lyssna-random-playback-button";
const randomNumber = () => crypto.getRandomValues(new Uint32Array(1))[0];

function orderKey(seed: number, item: PlaylistEntry, index: number) {
  let hash = 2166136261 ^ seed;
  for (const character of item?.uid || (item?.uri ?? "") + ":" + index) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return hash >>> 0;
}

function matchesPlaylistItem(row: HTMLElement, playlist: string, uid: string) {
  for (const props of rowProps(row, 32)) {
    const item = props.item as Track | undefined;
    if (props.contextUri === playlist && (props.uid ?? item?.uid) === uid) return true;
  }
  return false;
}

function sortControl(trigger: HTMLElement, playlist: string) {
  let controller: SortControl | undefined;
  let matchesPlaylist = false;
  for (const props of rowProps(trigger, 75, true)) {
    const value = props.value as (SortControl & { list?: { uri?: string }; playlist?: { metadata?: { uri?: string } } }) | undefined;
    const uri = value?.list?.uri ?? value?.playlist?.metadata?.uri ?? props.uri;
    if (typeof uri === "string" && playlistUri.test(uri)) {
      if (uri !== playlist) return;
      matchesPlaylist = true;
    }
    if (value && typeof value.setSortState === "function" && Object.hasOwn(value, "sortState")) controller = value;
    if (controller && matchesPlaylist) return controller;
  }
}

// Spotify keeps a native field selected underneath custom sorting. Mirror
// its Encore indicator without moving a node owned by Spotify's React tree.
function syncRecordedArrow(column: HTMLElement, button: HTMLButtonElement, direction: Sort["lyssnaRecorded"]) {
  const order = direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none";
  if (column.getAttribute("aria-sort") !== order) column.setAttribute("aria-sort", order);
  const existing = button.querySelector("svg");
  if (!direction) { existing?.remove(); return; }
  // Duration puts the arrow before the clock. Text columns put it last.
  const native = column.parentElement?.querySelector(
    ':scope > [aria-sort]:not([aria-sort="none"], .lyssna-recorded-header) .main-trackList-sortable > svg[style*="--text-bright-accent"]',
  );
  const sourceOrder = native?.closest("[aria-sort]")?.getAttribute("aria-sort") ?? "descending";
  if (existing?.dataset.sourceOrder === sourceOrder && existing.dataset.native === String(!!native)) return;
  const arrow = native ? native.cloneNode(true) as SVGSVGElement : document.createElementNS("http://www.w3.org/2000/svg", "svg");
  if (!native) {
    // The active field can be hidden in a narrow playlist.
    arrow.setAttribute("viewBox", "0 0 16 16");
    arrow.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(arrow.namespaceURI, "path");
    path.setAttribute("d", "M2 6h12l-6 6Z");
    arrow.append(path);
  }
  arrow.dataset.sourceOrder = sourceOrder;
  arrow.dataset.native = String(!!native);
  existing?.remove();
  button.append(arrow);
}

function styleSortOption(option: HTMLButtonElement, name: string, sample: Element, selected: boolean, viewChoice?: Element) {
  option.dataset.sortLabel = name;
  option.className = (selected ? viewChoice ?? sample : sample).className;
  option.setAttribute("aria-checked", String(selected));
  option.replaceChildren(...[...sample.children].map(node => node.cloneNode(true)));
  const label = option.querySelector('[data-encore-id="text"]');
  if (label) label.textContent = name;
  else option.textContent = name;
  if (!selected) return;
  const trailing = viewChoice?.lastElementChild;
  if (trailing?.querySelector("svg")) {
    option.append(trailing.cloneNode(true));
    return;
  }
  const spotify = spicetify() as (ReturnType<typeof spicetify> & { SVGIcons?: { check?: string } }) | undefined;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-lyssna-random-check", "");
  svg.innerHTML = spotify?.SVGIcons?.check ?? '<path fill="none" stroke="currentColor" stroke-width="1.5" d="m1 8.5 4 4 10-10"/>';
  option.append(svg);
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
  const snapshots = new Map<string, { uri: string; expires: number; pending: Promise<Rows>; moved?: () => boolean }>();
  let frame = 0;
  let trigger: HTMLButtonElement | undefined;
  let triggerLabel: string | null = null;
  let lastLocation = host.viewLocation();
  let freshPlaylist: string | undefined;
  let restoreRecorded = true;
  let activeRow: HTMLElement | undefined;
  let activeButton: HTMLButtonElement | undefined;
  let lastPlayback: { context?: string; uid?: string; playing: boolean } | undefined;

  const enabled = () => getSetting("randomPlaylistSort");
  let recordingEnabled = readSettings().playlist_recording_progress;
  const custom = (uri: string, query?: Query) => playlistUri.test(uri) &&
    ((recordingEnabled && !!query?.sort?.lyssnaRecorded) || (enabled() && Number.isSafeInteger(query?.sort?.lyssnaRandomSeed)));
  type Entry = Pick<Awaited<ReturnType<typeof listRecordedTracks>>[number], "coverage" | "duration">;
  let scores: Promise<Map<string, Entry>> | undefined;
  function recordingScores() {
    return scores ??= listRecordedTracks().then(records => new Map(records.map(item => [item.key, item] as const)))
      .catch(error => { scores = undefined; throw error; });
  }
  function recordingOrder(records: Map<string, Entry>, track: PlaylistEntry) {
    if (!track?.uri) return 0;
    const item = records.get(recordingKey(track.uri));
    if (!item) return 0;
    const duration = typeof track.duration === "number" ? track.duration : track.duration?.milliseconds ?? track.duration_ms;
    const percent = item.coverage.sealed ? 100 : recordingPercent(item.coverage, duration || item.duration || 0, false) ?? 0;
    // Reserve zero for unrecorded tracks. Each version has its own 0-100 range.
    return (item.coverage.version ?? 1) * 101 + percent;
  }
  let refreshTimer: number | undefined;
  // The progress rings listen directly to saves. Keep the sort snapshot
  // unchanged during capture, even if Spotify requests another page.
  let deferred: { coverage: RecordingUpdate; snapshot: NonNullable<typeof scores> } | undefined;
  function flushRecording() {
    if (!deferred || deferred.coverage.uri === host.playbackItemUri()) return;
    const { coverage, snapshot } = deferred;
    deferred = undefined;
    if (snapshot === scores) recordingChanged(coverage);
  }
  host.watch(flushRecording);
  window.addEventListener(savedAudioUpdated, event => {
    if (!scores || !recordingEnabled) return;
    flushRecording();
    const coverage = (event as CustomEvent<RecordingUpdate>).detail;
    if (!coverage.sealed && coverage.uri === host.playbackItemUri()) {
      deferred = { coverage, snapshot: scores };
      return;
    }
    if (deferred?.coverage.uri === coverage.uri) deferred = undefined;
    recordingChanged(coverage);
  });
  window.addEventListener(savedAudioCleared, event => {
    const uri = event instanceof CustomEvent ? event.detail : undefined;
    if (!uri || deferred?.coverage.uri === uri) deferred = undefined;
    recordingChanged(undefined, uri);
  });
  function recordingChanged(coverage?: RecordingUpdate, clearedUri?: string) {
    const pending = scores;
    if (!pending || !recordingEnabled) return;
    void pending.then(records => {
      if (scores !== pending) return;
      if (coverage) {
        const old = records.get(coverage.uri);
        const duration = coverage.duration || old?.duration;
        const track = { uri: coverage.uri, duration };
        const before = recordingOrder(records, track);
        records.set(coverage.uri, { coverage, duration });
        if (duration && before === recordingOrder(records, track)) return;
      } else if (clearedUri) {
        if (!records.delete(clearedUri)) return;
      } else records.clear();
      scheduleProgressSort();
    }, () => {});
  }
  function refreshProgressSort(uri: string) {
    const id = playlistPath.exec(host.viewLocation() ?? "")?.[1];
    if (!id || uri !== "spotify:playlist:" + id || !trigger?.isConnected || !recordingEnabled) return;
    const control = sortControl(trigger, uri);
    const state = control?.sortState;
    if (control && state?.lyssnaRecorded)
      control.setSortState({ ...state, lyssnaRecordingRevision: randomNumber() });
  }
  function scheduleProgressSort() {
    if (!scores || refreshTimer !== undefined) return;
    refreshTimer = window.setTimeout(() => {
      refreshTimer = undefined;
      const changed = new Set<string>();
      for (const [key, snapshot] of snapshots) if (snapshot.moved?.()) {
        snapshots.delete(key);
        changed.add(snapshot.uri);
      }
      changed.forEach(refreshProgressSort);
    }, 350);
  }
  watchRecordingMatches(scheduleProgressSort);
  window.addEventListener(playlistContentsChanged, event => {
    const uri = (event as CustomEvent<string>).detail;
    for (const [key, entry] of snapshots) if (entry.uri === uri) snapshots.delete(key);
    refreshProgressSort(uri);
  });
  const nativeQuery = (query?: Query) => ({ ...query, sort: undefined });

  async function sortedPage<K extends "items" | "data", P extends Rows & Record<K, PlaylistEntry[]>>(
    uri: string, query: Query | undefined, key: K, reader: (uri: string, query?: Query) => Promise<P>,
  ): Promise<P> {
    if (!custom(uri, query)) return reader(uri, query);
    const direction = query!.sort!.lyssnaRecorded;
    const seed = launchSeed ^ (query!.sort!.lyssnaRandomSeed ?? 0);
    const options = { ...nativeQuery(query), offset: 0, limit: -1 };
    const cacheKey = JSON.stringify([key, uri, direction, seed, options]);
    let entry = snapshots.get(cacheKey);
    if (!entry || entry.expires <= Date.now()) {
      const pending = Promise.all([reader(uri, options), direction ? recordingScores() : undefined]).then(async ([result, progress]) => {
        if (result[key].length !== result.totalLength) throw new Error("Spotify returned an incomplete playlist.");
        if (progress) {
          // Keep Spotify responsive while missing release codes arrive in batches.
          const matching = matchRecordingRows(result[key].flatMap(item => item?.uri ? [{
            uri: item.uri, isrc: item.metadata?.isrc,
            duration: typeof item.duration === "number" ? item.duration : item.duration?.milliseconds ?? item.duration_ms,
          }] : []));
          await Promise.race([matching, new Promise<void>(done => window.setTimeout(done, 600))]);
        }
        const sign = direction === "desc" ? -1 : 1;
        const ranked = result[key].map((item, index) => ({ item, index, order: progress
          ? sign * recordingOrder(progress, item)
          : orderKey(seed, item, index) }))
          .sort((a, b) => a.order - b.order || a.index - b.index);
        const cached = snapshots.get(cacheKey);
        if (cached?.pending === pending) {
          cached.expires = Date.now() + 5000;
          // Keep pagination stable until a row crosses a neighbour, including ties.
          if (progress) cached.moved = () => {
            let previous = -Infinity;
            return ranked.some(({ item, index }, i) => {
              const order = sign * recordingOrder(progress, item);
              const moved = order < previous || (order === previous && index < ranked[i - 1].index);
              previous = order;
              return moved;
            });
          };
        }
        return { ...result, [key]: ranked.map(({ item }) => item) };
      }).catch(error => {
        if (snapshots.get(cacheKey)?.pending === pending) snapshots.delete(cacheKey);
        throw error;
      });
      entry = { uri, expires: Infinity, pending };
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
    if (!custom(uri, query)) return readPlaylist(uri, metadata, query);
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
      if (!custom(uri, query)) return readList(uri, metadata, query);
      const [list, items] = await Promise.all([
        readList(uri, metadata, { ...nativeQuery(query), offset: 0, limit: 0 }),
        sortedPage(uri, query, "data", readListContents),
      ]);
      return { ...list, items };
    };
  }

  player.play = async (source, origin, options) => {
    const query = source.playlistQueryOptions;
    if (!playbackIsLocal() || !custom(source.uri, query)) return play(source, origin, options);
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
      await requireLocalPlayback();
      return await play({ uri: `spotify:trackset:Lyssna ${query?.sort?.lyssnaRecorded ? "Recorded" : "Random"} ${playlist} ${crypto.randomUUID()}`, pages: [{ items: queue }] },
        { ...origin, viewURI: source.uri },
        { repeat: { off: 0, context: 1, track: 2 }[host.repeat()], ...options, shuffle: false, skipTo: { uri, uid, index } });
    } catch (error) {
      host.notifyError("Spotify couldn't play the playlist in this order.");
      throw error;
    }
  };

  function clearLabel() {
    if (!trigger?.hasAttribute(randomActive)) return;
    const label = trigger.getAttribute(randomActive);
    trigger.removeAttribute(randomActive);
    if (trigger.getAttribute("aria-label") === label) {
      if (triggerLabel === null) trigger.removeAttribute("aria-label");
      else trigger.setAttribute("aria-label", triggerLabel);
    }
  }

  function syncPlaybackRow(view: HTMLElement | null | undefined, playlistId: string | undefined) {
    const context = host.playbackContextUri();
    const playlist = `spotify:playlist:${playlistId}`;
    const uid = host.playbackItemUid();
    const row = view && playlistId && uid && sortedPlaylistContext.exec(context ?? "")?.[1] === playlistId
      ? Array.from(view.querySelectorAll<HTMLElement>(rowSelector)).find(each => matchesPlaylistItem(each, playlist, uid))
      : undefined;
    if (activeRow !== row) {
      activeRow?.removeAttribute(playbackRow);
      activeButton?.remove();
      activeRow = row;
      activeButton = undefined;
    }
    if (!row) return;
    const playing = host.playing();
    row.setAttribute(playbackRow, playing ? "playing" : "paused");
    const index = row.querySelector(".main-trackList-rowSectionIndex");
    if (!index) {
      activeButton?.remove();
      activeButton = undefined;
      return;
    }
    if (!activeButton?.isConnected || activeButton.parentElement !== index) {
      activeButton?.remove();
      const button = document.createElement("button");
      button.type = "button";
      button.className = "main-trackList-rowImagePlayButton";
      button.setAttribute(playbackButton, "");
      button.addEventListener("click", event => {
        event.stopPropagation();
        const currentPlaylist = sortedPlaylistContext.exec(host.playbackContextUri() ?? "")?.[1];
        const currentUid = host.playbackItemUid();
        if (currentPlaylist && currentUid && matchesPlaylistItem(row, `spotify:playlist:${currentPlaylist}`, currentUid)) host.toggle();
      });
      activeButton = button;
      index.append(button);
    }
    activeButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  }

  function chooseSort(current: HTMLButtonElement, uri: string, recording: boolean, fromMenu: boolean) {
    const controller = sortControl(current, uri);
    if (!(recording ? recordingEnabled : enabled()) || !current.isConnected || !controller) return;
    const present = controller.sortState;
    if (fromMenu) current.click();
    restoreRecorded = false;
    scores = undefined;
    snapshots.clear();
    const base = { field: present?.field ?? "TITLE", order: present?.order ?? "ASC" };
    controller.setSortState(recording
      ? { ...base, lyssnaRecorded: present?.lyssnaRecorded === "desc" ? "asc" : "desc" }
      : { ...base, lyssnaRandomSeed: randomNumber() });
    schedule();
  }

  function sync() {
    const playlist = playlistPath.exec(host.viewLocation() ?? "");
    const view = playlist ? host.mainView() : undefined;
    syncPlaybackRow(view, playlist?.[1]);
    const next = view?.querySelector<HTMLButtonElement>(triggerSelector);
    if (trigger !== next) clearLabel();
    trigger = next ?? undefined;
    if (!trigger || !playlist) return;
    const current = trigger;
    const uri = "spotify:playlist:" + playlist[1];
    const sort = sortControl(current, uri);
    const state = sort?.sortState;
    const selected = state?.lyssnaRecorded ? "Progress" : Number.isSafeInteger(state?.lyssnaRandomSeed) ? "Random" : undefined;
    const available = selected === "Progress" ? recordingEnabled : enabled();
    // Spotify can preload rows using the underlying native field before
    // our playlist readers attach. Request a fresh page in the saved direction.
    if (restoreRecorded && sort && state?.lyssnaRecorded && recordingEnabled) {
      restoreRecorded = false;
      scores = undefined;
      snapshots.clear();
      sort.setSortState({ ...state, lyssnaRecordingRevision: randomNumber() });
    }
    if (sort && freshPlaylist === playlist[1]) {
      freshPlaylist = undefined;
      if (selected === "Random" && state && available) sort.setSortState({ ...state, lyssnaRandomSeed: randomNumber() });
    }
    if (selected && available) {
      const label = current.getAttribute("aria-label");
      if (!current.hasAttribute(randomActive) || label !== current.getAttribute(randomActive)) triggerLabel = label;
      current.setAttribute(randomActive, selected);
      current.setAttribute("aria-label", selected);
    } else {
      clearLabel();
      if (selected && state && !available) sort?.setSortState({ field: state.field, order: state.order });
    }
    const column = recordingEnabled && view?.querySelector<HTMLElement>(".lyssna-recorded-header");
    if (column) {
      const button = column.querySelector("button");
      if (button) {
        syncRecordedArrow(column, button, state?.lyssnaRecorded);
        button.disabled = !sort;
        button.onclick = event => {
          event.stopPropagation();
          chooseSort(current, uri, true, false);
        };
      }
    }
    const menu = document.getElementById(current.getAttribute("aria-controls") ?? "");
    if (!menu || menu.getAttribute("role") !== "menu") return;
    const rows = [...menu.children];
    const sectionEnd = menu.querySelectorAll(':scope > [data-encore-id="menuSectionHeader"]')[1];
    const sectionIndex = sectionEnd ? rows.indexOf(sectionEnd) : rows.length;
    const sortOptions = rows.slice(0, sectionIndex)
      .filter(row => row.getAttribute("role") === "menuitemradio" && !row.hasAttribute(randomRow));
    for (const row of sortOptions) {
      if (selected && available && row.getAttribute("aria-checked") === "true") {
        row.setAttribute(inactiveSort, "");
        row.setAttribute("aria-checked", "false");
      } else if ((!selected || !available) && row.hasAttribute(inactiveSort)) {
        row.removeAttribute(inactiveSort);
        row.setAttribute("aria-checked", "true");
      }
    }
    const sample = sortOptions.find(row => row.getAttribute("aria-checked") === "false" && !row.hasAttribute(inactiveSort));
    const viewChoice = rows.slice(sectionIndex + 1).find(row => row.matches('[role="menuitemradio"][aria-checked="true"]'));
    for (const name of ["Random", "Progress"]) {
      const recording = name === "Progress";
      const existing = menu.querySelector<HTMLButtonElement>(`[${randomRow}="${name}"]`);
      if (!sort || !(recording ? recordingEnabled : enabled())) {
        existing?.remove();
        continue;
      }
      if (!sample) continue;
      const checked = selected === name;
      const label = recording && checked ? name + (state?.lyssnaRecorded === "asc" ? " ↑" : " ↓") : name;
      if (existing) {
        if (existing.getAttribute("aria-checked") !== String(checked) || existing.dataset.sortLabel !== label)
          styleSortOption(existing, label, sample, checked, viewChoice);
        continue;
      }
      const option = document.createElement("button");
      option.type = "button";
      option.tabIndex = -1;
      option.setAttribute(randomRow, name);
      option.setAttribute("role", "menuitemradio");
      option.setAttribute("data-encore-id", "menuRow");
      option.setAttribute("data-row-size", sample.getAttribute("data-row-size") ?? "small");
      styleSortOption(option, label, sample, checked, viewChoice);
      option.addEventListener("click", () => chooseSort(current, uri, recording, true));
      useVisibleEncoreMenuOrder(menu, () => !!menu.querySelector("[" + randomRow + "]"));
      menu.insertBefore(option, sectionEnd ?? null);
      if (checked && menu.contains(document.activeElement) && document.activeElement?.hasAttribute(inactiveSort))
        option.focus({ preventScroll: true });
    }
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; sync(); });
  }
  // Switching to the native field behind Progress may leave its field,
  // direction and toolbar text unchanged. Reconcile even on that click.
  document.addEventListener("click", event => {
    if (!trigger?.hasAttribute(randomActive) || !(event.target instanceof Element)) return;
    const native = event.target.closest('.main-trackList-trackListHeaderRow [role="columnheader"]:not(.lyssna-recorded-header) .main-trackList-sortable');
    if (native && host.mainView()?.contains(native)) schedule();
  }, true);
  const selector = triggerSelector + ', .main-trackList-trackListHeaderRow, [role="menu"][id^="sortboxlist-"]';
  const observer = new MutationObserver(records => {
    if (!playlistPath.test(host.viewLocation() ?? "") && !trigger) return;
    const loadingPlaylist = freshPlaylist ? host.mainView() : null;
    const randomPlaylist = sortedPlaylistContext.exec(host.playbackContextUri() ?? "")?.[1];
    const watchingRows = randomPlaylist && playlistPath.exec(host.viewLocation() ?? "")?.[1] === randomPlaylist;
    const watched = watchingRows ? `${selector}, ${rowSelector}` : selector;
    if (records.some(record => loadingPlaylist?.contains(record.target) || record.attributeName === "aria-expanded" ||
      record.type === "attributes" && watchingRows && record.target instanceof Element && record.target.closest("[role='row']") ||
      record.target instanceof Element && record.target.closest(watched) ||
      [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element && (node.matches(watched) || node.querySelector(watched))))) schedule();
  });
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "aria-sort", "aria-rowindex", "href"] });
  host.watchControls(() => {
    const context = host.playbackContextUri();
    if (!activeRow && !sortedPlaylistContext.test(context ?? "")) {
      lastPlayback = undefined;
      return;
    }
    const uid = host.playbackItemUid();
    const playing = host.playing();
    if (lastPlayback?.context === context && lastPlayback?.uid === uid && lastPlayback?.playing === playing) return;
    lastPlayback = { context, uid, playing };
    schedule();
  });
  host.watchViewSwitch((source, action) => {
    if (source !== "route") return;
    const location = host.viewLocation();
    const previous = playlistPath.exec(lastLocation ?? "")?.[1];
    const playlist = playlistPath.exec(location ?? "")?.[1];
    if (action === "POP" || playlist !== previous) freshPlaylist = undefined;
    if ((action === "PUSH" || action === "REPLACE") && (playlist !== previous || location === lastLocation)) {
      freshPlaylist = playlist;
    }
    if (playlist !== previous || location === lastLocation) {
      restoreRecorded = true;
      scores = undefined;
      snapshots.clear();
    }
    lastLocation = location;
    schedule();
  });
  window.addEventListener(settingsEvent, () => {
    const next = readSettings().playlist_recording_progress;
    if (recordingEnabled === next) return;
    recordingEnabled = next;
    scores = undefined;
    snapshots.clear();
    schedule();
  });
  subscribeSettings(schedule);
  schedule();
}
