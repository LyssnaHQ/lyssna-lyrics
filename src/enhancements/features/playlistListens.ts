import { isString } from "../../value-types";
import { ignoreFailure } from "../../ignore-failure";
import type { Host } from "../../host";
import { Spicetify } from "../compat";
import { rowProps, playlistTrackRow, rowSelector } from "../trackRows";

const playlistPath = /^\/playlist\/([A-Za-z0-9]{22})(?:[/?#]|$)/;
const playlistFormat = /^(?:wrapped-\d{4}-|all-time-)/;
const allTimePlaylist = "37i9dQZF1CKMFBxUbxRIAg";
const playLabel = "lyssna-playlist-listens";
type Listens = { count: number; note?: string; text?: string };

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

function paint(row: HTMLElement, listens: Listens | undefined, colour: string) {
  let label = row.querySelector<HTMLElement>(`.${playLabel}`);
  if (!listens) { label?.remove(); return; }
  const artist = row.querySelector("a[href^='/artist/']");
  const line = artist?.parentElement;
  if (!line) { label?.remove(); return; }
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
  const title = listens.note ?? "How often you played it";
  if (label.title !== title) label.title = title;
  if (label.parentElement !== line || label.nextElementSibling !== artist) line.insertBefore(label, artist);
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
    let frame = 0;
    let observer: MutationObserver | undefined;
    let main: HTMLElement | null | undefined;
    cleanup = () => {
      active = false;
      observer?.disconnect();
      cancelAnimationFrame(frame);
      main?.querySelectorAll(`.${playLabel}`).forEach(label => label.remove());
    };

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
    main = host.mainView();
    if (!main) return;

    function reconcile() {
      frame = 0;
      for (const row of main!.querySelectorAll<HTMLElement>(rowSelector)) {
        const track = playlistTrackRow(row);
        if (!track || (track.context && track.context !== playlist)) { paint(row, undefined, colour); continue; }
        let listens = byTrack.get(track.uri);
        if (listens === null) {
          const uid = rowUid(row, playlist, track.uri);
          listens = uid ? byUid.get(uid) : undefined;
        }
        paint(row, listens, colour);
      }
      // The synchronous pass already covered every visible row. Discard
      // the label insertions and text changes made by paint itself.
      observer?.takeRecords();
    }
    observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(reconcile);
    });
    observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["href", "aria-rowindex", "data-uri"] });
    reconcile();
  }

  function sync() {
    const id = playlistPath.exec(host.viewLocation() ?? "")?.[1];
    if (id === activeId) return;
    cleanup?.();
    cleanup = undefined;
    activeId = id;
    if (id) void watch(id).catch(ignoreFailure);
  }
  host.watchViewSwitch(source => { if (source === "route") sync(); });
  sync();
}
