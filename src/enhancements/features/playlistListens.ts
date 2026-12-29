import { isString } from "../../value-types";
import { ignoreFailure } from "../../ignore-failure";
import type { Host } from "../../host";
import { Spicetify } from "../compat";
import { rowProps, playlistTrackRow, rowSelector } from "../trackRows";

const playlistPath = /^\/playlist\/([A-Za-z0-9]{22})(?:[/?#]|$)/;
const playlistFormat = /^(?:wrapped-\d{4}-|all-time-)/;
const allTimePlaylist = "37i9dQZF1CKMFBxUbxRIAg";
const playLabel = "lyssna-playlist-listens";
const defaultNote = "How often you played it";
type Listens = { count: number; note?: string; text?: string };
type PaintedRow = { listens: Listens | undefined; label: HTMLElement | undefined };

function readListens(attributes?: Record<string, string>): Listens | undefined {
  const value = attributes?.playCount;
  if (!isString(value) || !/^\d+$/.test(value)) return;
  const count = Number(value);
  if (!Number.isSafeInteger(count)) return;
  const note = isString(attributes?.recsplanation) ? attributes.recsplanation.trim() : undefined;
  return { count, note: note && note.length <= 300 ? note : undefined };
}

function rowUid(row: HTMLElement, playlist: string, track: string) {
  for (const props of rowProps(row, 10)) {
    const item = props.item as { uri?: string; uid?: string } | undefined;
    if ((props.uri ?? item?.uri) !== track || (props.contextUri && props.contextUri !== playlist)) continue;
    const uid = props.uid ?? item?.uid;
    if (isString(uid)) return uid;
  }
}

function unchanged(previous: PaintedRow | undefined, listens: Listens | undefined) {
  if (!previous || previous.listens !== listens) return false;
  // Check the plugin's own attributes without watching every class and
  // tooltip change in the main view.
  const { label } = previous;
  return !label || (label.className === playLabel && label.title === (listens?.note ?? defaultNote));
}

function firstArtist(row: HTMLElement) {
  for (const link of row.getElementsByTagName("a")) {
    if (link.getAttribute("href")?.startsWith("/artist/")) return link;
  }
}

function paint(row: HTMLElement, listens: Listens | undefined, colour: string, label: HTMLElement | undefined) {
  const artist = listens && firstArtist(row);
  const line = artist?.parentElement;
  if (!listens || !artist || !line) { label?.remove(); return; }
  const text = listens.text ??= `${listens.count.toLocaleString()} ${listens.count === 1 ? "listen" : "listens"}`;
  for (let child = line.firstElementChild; child; child = child.nextElementSibling) {
    if (child !== label && child.textContent?.trim() === text) {
      label?.remove();
      return;
    }
  }

  if (!label) {
    label = document.createElement("span");
    label.className = playLabel;
    label.style.setProperty("--playlist-listens-colour", colour);
  }
  if (label.textContent !== text) label.textContent = text;
  const title = listens.note ?? defaultNote;
  if (label.title !== title) label.title = title;
  if (label.parentElement !== line || label.nextElementSibling !== artist) line.insertBefore(label, artist);
  return label;
}

function observeLabels(main: HTMLElement, colour: string, rowListens: (row: HTMLElement) => Listens | undefined) {
  let frame = 0;
  let painted = new WeakMap<Node, PaintedRow>();
  let rowCount = 0;

  function reconcile() {
    frame = 0;
    const rows = main.querySelectorAll<HTMLElement>(rowSelector);
    rowCount = rows.length;
    for (const row of rows) {
      // Spotify can change the track or UID in React without editing this row.
      const listens = rowListens(row);
      if (unchanged(painted.get(row), listens)) continue;
      const labels = row.getElementsByClassName(playLabel);
      // This collection is live. Count duplicates before moving or removing a label.
      const count = labels.length;
      const label = paint(row, listens, colour, labels[0] as HTMLElement | undefined);
      if (count > 1) painted.delete(row);
      else painted.set(row, { listens, label });
    }
    // Ignore label changes made by this synchronous pass.
    observer.takeRecords();
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      // With a full list replacement, forget all rows in one step.
      if (records.length >= rowCount || record.addedNodes.length >= rowCount) {
        painted = new WeakMap();
        break;
      }
      for (let node: Node | null = record.target; node && node !== main; node = node.parentNode) {
        painted.delete(node);
      }
      // An offscreen row may have changed while detached.
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        painted.delete(node);
        if (node.firstElementChild) node.querySelectorAll(rowSelector).forEach(row => painted.delete(row));
      }
    }
    // In-place text edits can affect native listen counts. Invalidate
    // them for the next pass without scheduling extra frames.
    if (!frame && records.some(r => r.type !== "characterData")) frame = requestAnimationFrame(reconcile);
  });
  reconcile();
  observer.observe(main, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ["href", "aria-rowindex", "data-uri"],
  });
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    main.querySelectorAll(`.${playLabel}`).forEach(label => label.remove());
  };
}

export function startPlaylistListens(host: Host) {
  const playlists = Spicetify.Platform?.PlaylistAPI;
  if (!playlists?.getMetadata || !playlists.getContents) return;
  const readMetadata = playlists.getMetadata.bind(playlists);
  const readContents = playlists.getContents.bind(playlists);
  let activeId: string | undefined;
  let cleanup: (() => void) | undefined;

  async function watch(id: string) {
    const playlist = `spotify:playlist:${id}`;
    let active = true;
    cleanup = () => { active = false; };

    const format = (await readMetadata(playlist))?.formatListData?.type ?? "";
    if (!active || (id !== allTimePlaylist && !playlistFormat.test(format))) return;
    const colour = id === allTimePlaylist ? "#cff56a" : format === "wrapped-2026-top100" ? "#f7948b" : "#9691ff";
    const byUid = new Map<string, Listens | undefined>();
    // Null requests a UID lookup. Undefined means the track is absent.
    const byTrack = new Map<string, Listens | null>();
    let hasListens = false;
    const pageSize = 100;
    for (let offset = 0; active && offset < 500;) {
      const page = await readContents(playlist, { offset, limit: pageSize });
      if (!active || !page?.items?.length) break;
      for (const item of page.items) {
        if (!item?.uri) continue;
        const listens = readListens(item.formatListAttributes);
        hasListens ||= !!listens;
        if (item.uid) byUid.set(item.uid, listens);
        const previous = byTrack.get(item.uri);
        if (previous === undefined) byTrack.set(item.uri, listens ?? null);
        else if (previous && (previous.count !== listens?.count || previous.note !== listens.note)) byTrack.set(item.uri, null);
      }
      offset += page.items.length;
      if (offset >= (page.totalLength ?? offset)) break;
    }
    if (!active || !hasListens) return;
    const main = host.mainView();
    if (!main) return;

    function rowListens(row: HTMLElement) {
      const track = playlistTrackRow(row);
      if (!track || (track.context && track.context !== playlist)) return;
      const listens = byTrack.get(track.uri);
      if (listens !== null) return listens;
      const uid = rowUid(row, playlist, track.uri);
      return uid ? byUid.get(uid) : undefined;
    }

    cleanup = observeLabels(main, colour, rowListens);
  }

  function sync(location = host.viewLocation()) {
    const id = playlistPath.exec(location ?? "")?.[1];
    if (id === activeId) return;
    cleanup?.();
    cleanup = undefined;
    activeId = id;
    if (id) void watch(id).catch(ignoreFailure);
  }
  host.watchRoute(sync);
  sync();
}
