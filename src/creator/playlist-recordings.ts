import { createElement } from "react";
import { PlaylistExportMenu } from "./playlist-export-menu";
import { playlistColumnOrder } from "./playlist-column-order";
import { indexRecording, matchRecordingRows, recordingCode, recordingKey, watchRecordingMatches } from "./recording-identity";
import { logDiagnostic } from "../diagnostics";
import { someNode } from "../enhancements/dom";
import { getSettings, SETTINGS_CHANGED_EVENT } from "../enhancements/config";
import type { Host } from "../host";
import { playlistContentsChanged, playlistId } from "../spotify-song";
import { Spicetify } from "../enhancements/compat";
import { rowSelector, spotifyTrackRow } from "../enhancements/trackRows";
import { couldBeComplete, isRecordingComplete, listRecordedTracks, previousPercent, recordingLabel, recordingPercent, savedAudioCleared,
  savedAudioUpdated, type RecordingCoverage } from "./captured-replay";
import { exportStored, type RecordedPlaylist } from "./stored-export";
import { recordingExportEnabled, type RecordingFormat } from "./recording-export";

type Row = { uri?: string; uid?: string; name?: string; artists?: { name?: string }[]; album?: { name?: string };
  isrc?: string; metadata?: { isrc?: string }; external_ids?: { isrc?: string }; externalIds?: { isrc?: string };
  duration?: { milliseconds?: number } | number; duration_ms?: number; addedAt?: string | number; added_at?: string;
  addedBy?: { uri?: string } | string; dateAdded?: number | string };
export async function readRecordedPlaylist(id: string, signal: AbortSignal): Promise<RecordedPlaylist> {
  const api = Spicetify.Platform?.PlaylistAPI;
  if (!api?.getContents) throw new Error("Spotify playlists unavailable.");
  const uri = "spotify:playlist:" + id;
  const metadata = await api.getMetadata?.(uri).catch(() => undefined);
  const tracks: RecordedPlaylist["tracks"] = [];
  // Without a sort or filter Spotify returns the playlist owner's custom order.
  while (true) {
    signal.throwIfAborted();
    const page = await api.getContents(uri, { offset: tracks.length, limit: 200 });
    const items: Row[] = page.items ?? [];
    if (!items.length && tracks.length < (page.totalLength ?? 0)) throw new Error("Incomplete playlist.");
    for (const row of items) {
      tracks.push({ position: tracks.length + 1, uri: row?.uri ?? "", uid: row?.uid, title: row?.name ?? "",
        isrc: row?.metadata?.isrc ?? row?.external_ids?.isrc ?? row?.externalIds?.isrc ?? row?.isrc,
        artists: row?.artists?.map(a => a.name).filter(Boolean).join(", ") ?? "", album: row?.album?.name,
        duration: typeof row?.duration === "number" ? row.duration : row?.duration?.milliseconds ?? row?.duration_ms,
        addedAt: row?.addedAt ?? row?.added_at ?? row?.dateAdded ?? null,
        addedBy: typeof row?.addedBy === "string" ? row.addedBy : row?.addedBy?.uri });
    }
    if (!items.length || tracks.length >= (page.totalLength ?? (items.length < 200 ? tracks.length : Infinity))) break;
  }
  signal.throwIfAborted();
  return { uri, name: metadata?.name || "Spotify playlist", tracks };
}

export function playlistFiles<T extends { key: string }>(playlist: RecordedPlaylist, saved: Map<string, T>) {
  const files: T[] = [];
  if (!saved.size) return files;
  const seen = new Set<string>();
  for (const { uri } of playlist.tracks) {
    if (seen.has(uri)) continue;
    seen.add(uri);
    const item = saved.get(recordingKey(uri));
    if (item) files.push({ ...item, key: uri });
  }
  return files;
}

export function startPlaylistRecordings(host: Host) {
  const widthKey = "lyssna:recorded-column-width";
  const clampWidth = (width: number) => Math.max(96, Math.min(240, Math.round(width)));
  let width = clampWidth(Number(localStorage.getItem(widthKey)) || 112);
  let route: string | undefined;
  let cleanup: (() => void) | undefined;
  function watch(id: string) {
    const abort = new AbortController();
    const { signal } = abort;
    const playlistUri = "spotify:playlist:" + id;
    let main = host.mainView();
    let read: AbortController | undefined;
    let retry: number | undefined;
    let matchFrame = 0;
    let reportRows = false;
    let frame = 0;
    const header = document.createElement("div");
    header.className = "lyssna-playlist-recordings";
    const menu = recordingExportEnabled() ? host.mount(header) : undefined;
    const removed = (node: Node) => node instanceof Element;
    const added = (node: Node) => node instanceof Element && node !== header && !node.classList.contains("lyssna-recorded-ring");
    function affectsColumn(record: MutationRecord) {
      return main?.contains(record.target) && (record.type === "attributes" ||
        someNode(record.removedNodes, removed) || someNode(record.addedNodes, added));
    }
    const observer = new MutationObserver(records => {
      if (!main?.isConnected) {
        main = host.mainView();
        if (main) schedule();
        return;
      }
      if (records.some(affectsColumn)) schedule();
    });
    const markers = new Set<HTMLElement>();
    const column = document.createElement("div");
    column.className = "lyssna-recorded-header";
    column.setAttribute("role", "columnheader");
    column.setAttribute("aria-sort", "none");
    const sort = document.createElement("button");
    sort.type = "button";
    sort.className = "main-trackList-column main-trackList-sortable";
    const label = document.createElement("span");
    label.className = "encore-text-body-small";
    label.setAttribute("data-encore-id", "text");
    label.textContent = "Progress";
    sort.append(label);
    sort.title = "Sort by recording version, then progress";
    column.append(sort);
    let grid: HTMLElement | null = null;
    let stopOrdering: (() => void) | undefined;
    const divider = document.createElement("div");
    divider.className = "main-trackList-rowSeperator";
    divider.tabIndex = 0;
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-label", "Resize Progress column");
    divider.setAttribute("aria-orientation", "vertical");
    divider.setAttribute("aria-valuemin", "96");
    divider.setAttribute("aria-valuemax", "240");
    divider.dataset.skipInKeyboardNav = "true";
    column.prepend(divider);
    function resize(next: number, persist = false) {
      width = clampWidth(next);
      grid?.style.setProperty("--lyssna-recorded-width", width + "px");
      divider.setAttribute("aria-valuenow", String(width));
      if (persist) localStorage.setItem(widthKey, String(width));
    }
    const direction = () => getComputedStyle(column).direction === "rtl" ? 1 : -1;
    divider.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.stopPropagation();
      divider.setPointerCapture(event.pointerId);
      const start = width, sign = direction();
      divider.onpointermove = move => {
        if (move.pointerId === event.pointerId) resize(start + sign * (move.clientX - event.clientX));
      };
    };
    divider.onlostpointercapture = () => {
      divider.onpointermove = null;
      resize(width, true);
    };
    divider.ondblclick = () => resize(112, true);
    divider.onkeydown = event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      event.stopPropagation();
      resize(width + direction() * (event.key === "ArrowLeft" ? -8 : 8), true);
    };
    function detachColumn() {
      stopOrdering?.();
      stopOrdering = undefined;
      grid?.style.removeProperty("--lyssna-recorded-width");
      column.remove();
      const count = column.getAttribute("aria-colindex");
      if (grid && count && grid.getAttribute("aria-colcount") === count)
        grid.setAttribute("aria-colcount", String(Number(count) - 1));
      grid = null;
    }
    cleanup = () => {
      abort.abort();
      read?.abort();
      window.clearTimeout(retry);
      cancelAnimationFrame(matchFrame);
      cancelAnimationFrame(frame);
      observer.disconnect();
      menu?.unmount();
      header.remove();
      detachColumn();
      markers.forEach(marker => marker.remove());
    };
    let songs: RecordedPlaylist["tracks"] = [];
    const durations = new Map<string, number | undefined>();
    const byUid = new Map<string, string>();
    const saved = new Map<string, RecordingCoverage>();
    const complete = new Set<string>();
    function update() {
      complete.clear();
      for (const [key, entry] of saved) if (entry.sealed) complete.add(key);
      const count = songs.filter(t => complete.has(recordingKey(t.uri))).length;
      if (menu) menu.render(createElement(PlaylistExportMenu, { count, total: songs.length, start: startExport }));
      else header.textContent = count + "/" + songs.length + " recorded";
      schedule();
    }
    function schedule() {
      if (!frame && !signal.aborted) frame = requestAnimationFrame(paint);
    }
    function paint() {
      frame = 0;
      if (!main) return;
      const actions = main.querySelector('[data-testid="action-bar-row"]');
      if (actions && header.parentElement !== actions) actions.append(header);
      const stale = new Set(markers);
      let activeGrid: HTMLElement | null = null;
      let unmatched = 0;
      for (const row of main.querySelectorAll<HTMLElement>(rowSelector)) {
        const track = spotifyTrackRow(row, true);
        const uri = (track?.uid && byUid.get(track.uid)) || track?.uri || row.dataset.uri;
        if (!uri || (track?.context && track.context !== playlistUri)) continue;
        if (!durations.has(uri)) {
          if (track?.context === playlistUri) unmatched++;
          continue;
        }
        const list = row.closest<HTMLElement>('[role="grid"]');
        if (!list || (activeGrid && list !== activeGrid)) continue;
        activeGrid = list;
        const key = recordingKey(uri);
        const entry = saved.get(key);
        const percent = complete.has(key) ? 100 : recordingPercent(entry, durations.get(uri) || 0, false) ?? 0;
        let ring = row.querySelector<HTMLElement>(":scope > .lyssna-recorded-ring");
        if (!ring) {
          const marker = document.createElement("span");
          marker.className = "lyssna-recorded-ring ttml-recording-trigger";
          const circle = document.createElement("span");
          circle.className = "ttml-recording-ring";
          circle.setAttribute("aria-hidden", "true");
          marker.append(circle, document.createElement("span"));
          marker.setAttribute("role", "gridcell");
          row.append(marker);
          ring = marker;
        }
        const index = String(row.querySelectorAll(":scope > [role=gridcell]").length);
        if (ring.getAttribute("aria-colindex") !== index) ring.setAttribute("aria-colindex", index);
        stale.delete(ring);
        markers.add(ring);
        const legacy = previousPercent(entry, durations.get(uri) || 0);
        const label = legacy === undefined ? (entry ? "V" + entry.version + " " : "") + percent + "% recorded"
          : "V4 " + percent + "% / older " + legacy + "% recorded";
        if (ring.title !== label) {
          ring.title = label;
          ring.toggleAttribute("data-legacy", !!entry && entry.version !== 4);
          ring.setAttribute("aria-label", label);
          ring.style.setProperty("--recorded", percent + "%");
          ring.firstElementChild!.toggleAttribute("data-complete", percent >= 100);
          if (legacy === undefined) ring.style.removeProperty("--legacy-recorded");
          else ring.style.setProperty("--legacy-recorded", legacy + "%");
          ring.lastElementChild!.textContent = recordingLabel(percent, legacy);
        }
      }
      if (grid !== activeGrid) {
        detachColumn();
        grid = activeGrid;
        if (grid) resize(width);
      }
      const headings = grid?.querySelector<HTMLElement>(".main-trackList-trackListHeaderRow");
      if (grid && headings) {
        if (column.parentElement !== headings) {
          stopOrdering?.();
          stopOrdering = undefined;
          headings.append(column);
        }
        const count = headings.querySelectorAll(":scope > [role=columnheader]").length;
        if (column.getAttribute("aria-colindex") !== String(count)) column.setAttribute("aria-colindex", String(count));
        if (grid.getAttribute("aria-colcount") === String(count - 1)) grid.setAttribute("aria-colcount", String(count));
        if (getSettings().dragPlaylistColumns) stopOrdering ??= playlistColumnOrder(grid, headings);
        else if (stopOrdering) {
          stopOrdering();
          stopOrdering = undefined;
        }
      }
      stale.forEach(marker => { marker.remove(); markers.delete(marker); });
      if (reportRows && (markers.size || unmatched)) {
        reportRows = false;
        logDiagnostic("creator", "playlist-recording-rows", { visible: markers.size, unmatched, header: !!headings });
      }
    }
    async function startExport(format: RecordingFormat) {
      if (!recordingExportEnabled()) throw new Error("Export disabled.");
      const job = new AbortController();
      const latest = await readRecordedPlaylist(id, job.signal);
      await matchRecordingRows(latest.tracks, job.signal);
      const files = playlistFiles(latest, new Map((await listRecordedTracks()).map(item => [item.key, item])));
      return exportStored(host, files, format, job, latest);
    }
    window.addEventListener(savedAudioCleared, event => {
      if (event instanceof CustomEvent && event.detail) saved.delete(event.detail);
      else saved.clear();
      update();
    }, { signal });
    window.addEventListener(savedAudioUpdated, event => {
      const coverage: RecordingCoverage = (event as CustomEvent).detail;
      const firstSave = !saved.has(coverage.uri);
      const wasFull = complete.has(coverage.uri);
      saved.set(coverage.uri, coverage);
      if (firstSave) void matchRecordingRows(songs, read?.signal ?? signal);
      if (wasFull !== !!coverage.sealed) update();
      else schedule();
    }, { signal });
    window.addEventListener(SETTINGS_CHANGED_EVENT, schedule, { signal });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["href", "data-uri", "aria-rowindex"] });
    watchRecordingMatches(() => {
      if (!matchFrame) matchFrame = requestAnimationFrame(() => { matchFrame = 0; update(); });
    }, signal);
    async function reload(attempt = 0) {
      read?.abort();
      window.clearTimeout(retry);
      read = new AbortController();
      const current = read.signal;
      try {
        const playlist = await readRecordedPlaylist(id, current);
        if (current.aborted) return;
        const records = await listRecordedTracks();
        if (current.aborted) return;
        songs = playlist.tracks.filter(t => /^spotify:(track|local):/.test(t.uri));
        durations.clear();
        byUid.clear();
        for (const song of songs) {
          durations.set(song.uri, song.duration);
          if (song.uid) byUid.set(song.uid, song.uri);
        }
        saved.clear();
        for (const item of records) {
          saved.set(item.key, item.coverage);
          if (durations.has(item.key) && !durations.get(item.key)) durations.set(item.key, item.duration);
        }
        reportRows = true;
        update();
        await matchRecordingRows(songs, current);
        if (current.aborted) return;
        const keys = new Set(songs.map(song => recordingKey(song.uri)));
        // Older tracks may predate the seal. Inspect timing only near 100%.
        for (const item of records) {
          if (current.aborted) return;
          const duration = durations.get(item.key) || item.duration;
          const { sealed, frames, sampleRate } = item.coverage;
          if (!keys.has(item.key) || item.version === 4 || sealed || !duration || !couldBeComplete(frames, duration, sampleRate)) continue;
          if (await isRecordingComplete(item.key, duration).catch(() => false) && !current.aborted && saved.get(item.key) === item.coverage) {
            item.coverage.sealed = true;
            indexRecording(item);
          }
        }
        if (current.aborted) return;
        update();
        const shared = songs.filter(song => recordingKey(song.uri) !== song.uri);
        const unmatched = songs.filter(song => song.uri.startsWith("spotify:track:") && !complete.has(recordingKey(song.uri)));
        const missingIsrc = unmatched.filter(song => !recordingCode(song.uri)).length;
        const fullTitles = new Set(records.filter(item => complete.has(item.key) && recordingCode(item.key)).map(item => item.track?.title));
        const sameTitleDifferentCode = unmatched.filter(song => song.title && fullTitles.has(song.title) && recordingCode(song.uri)).length;
        const unindexedRecordings = records.filter(item => item.key.startsWith("spotify:track:") && !recordingCode(item.key)).length;
        logDiagnostic("creator", "playlist-recording-matches", { songs: songs.length, recordings: records.length,
          shared: shared.length, sharedComplete: shared.filter(song => complete.has(recordingKey(song.uri))).length,
          missingIsrc, unindexedRecordings, sameTitleDifferentCode });
        if (!attempt && records.length && unmatched.length && (missingIsrc || unindexedRecordings))
          retry = window.setTimeout(() => void reload(1), 65_000);
      } catch {
        if (current.aborted) return;
        logDiagnostic("creator", "playlist-recording-refresh-failed", { attempt });
        if (attempt < 3) retry = window.setTimeout(() => void reload(attempt + 1), 500 * 2 ** attempt);
      }
    }
    window.addEventListener(playlistContentsChanged, event => {
      if ((event as CustomEvent).detail === playlistUri) void reload();
    }, { signal });
    void reload();
  }
  function sync() {
    const id = playlistId(host.viewLocation() ?? "");
    if (route === id) return;
    cleanup?.();
    route = id;
    if (id) watch(id);
  }
  const stop = host.watchViewSwitch(source => { if (source === "route") sync(); });
  sync();
  return () => { stop(); cleanup?.(); };
}
