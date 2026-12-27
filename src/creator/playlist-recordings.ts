import { cancelEvent, stopPropagation } from "../listen";
import { readLocal, writeLocal } from "../local-storage";
import { createElement } from "react";
import { PlaylistExportMenu } from "./playlist-export-menu";
import { playlistColumnOrder } from "./playlist-column-order";
import { indexRecording, matchRecordingRows, recordingKey, watchRecordingMatches } from "./recording-identity";
import { logDiagnostic } from "../diagnostics";
import { someNode } from "../enhancements/dom";
import { getSettings, SETTINGS_CHANGED_EVENT } from "../enhancements/config";
import type { Host } from "../host";
import { playlistContentsChanged, playlistId } from "../spotify-song";
import { playlistFiles, readRecordedPlaylist, shouldRetryMatches, type RecordedPlaylist } from "./playlist-library";
import { playlistTrackRow, rowSelector } from "../enhancements/trackRows";
import { couldBeComplete, isRecordingComplete, previousPercent, recordedTracksByKey, recordingLabel, recordingPercent, savedAudioCleared,
  savedAudioUpdated, type RecordingCoverage } from "./captured-replay";
import { exportStored } from "./stored-export";
import { recordingExportEnabled, type RecordingFormat } from "./recording-export";

export function startPlaylistRecordings(host: Host) {
  const widthKey = "lyssna:recorded-column-width";
  const clampWidth = (width: number) => Math.max(96, Math.min(240, Math.round(width)));
  let width = clampWidth(Number(readLocal(widthKey)) || 112);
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
      if (!frame && records.some(affectsColumn)) schedule();
    });
    // Spotify recycles rows. Mark the rings seen in this paint so we can
    // remove stale ones without copying the whole set on each frame.
    const markers = new Map<HTMLElement, number>();
    let pass = 0;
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
      if (persist) writeLocal(widthKey, String(width));
    }
    const direction = () => getComputedStyle(column).direction === "rtl" ? 1 : -1;
    divider.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary) return;
      stopPropagation(event);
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
      cancelEvent(event);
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
      for (const marker of markers.keys()) marker.remove();
    };
    let songs: RecordedPlaylist["tracks"] = [];
    const durations = new Map<string, number | undefined>();
    const byUid = new Map<string, string>();
    const saved = new Map<string, RecordingCoverage>();
    const complete = new Set<string>();
    function clearSaved() {
      saved.clear();
      complete.clear();
    }
    function update() {
      let count = 0;
      if (complete.size) {
        for (const song of songs) if (complete.has(recordingKey(song.uri))) count++;
      }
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
      pass++;
      let activeGrid: HTMLElement | null = null;
      let unmatched = 0;
      for (const row of main.querySelectorAll<HTMLElement>(rowSelector)) {
        const track = playlistTrackRow(row, true);
        const uri = (track?.uid && byUid.get(track.uid)) || track?.uri || row.dataset.uri;
        if (!uri || (track?.context && track.context !== playlistUri)) continue;
        const duration = durations.get(uri);
        if (duration === undefined && !durations.has(uri)) {
          if (track?.context === playlistUri) unmatched++;
          continue;
        }
        const list = row.closest<HTMLElement>('[role="grid"]');
        if (!list || (activeGrid && list !== activeGrid)) continue;
        activeGrid = list;
        const key = recordingKey(uri);
        const entry = saved.get(key);
        const percent = entry?.sealed ? 100 : recordingPercent(entry, duration || 0, false) ?? 0;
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
        markers.set(ring, pass);
        const legacy = previousPercent(entry, duration || 0);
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
      markers.forEach((seen, marker) => {
        if (seen === pass) return;
        marker.remove();
        markers.delete(marker);
      });
      if (reportRows && (markers.size || unmatched)) {
        reportRows = false;
        logDiagnostic?.("creator", "playlist-recording-rows", { visible: markers.size, unmatched, header: !!headings });
      }
    }
    async function startExport(format: RecordingFormat) {
      if (!recordingExportEnabled()) throw new Error("Export disabled.");
      const job = new AbortController();
      const latest = await readRecordedPlaylist(id, job.signal);
      await matchRecordingRows(latest.tracks, job.signal);
      const files = playlistFiles(latest, await recordedTracksByKey());
      return exportStored(host, files, format, job, latest);
    }
    window.addEventListener(savedAudioCleared, event => {
      if (event instanceof CustomEvent && event.detail) {
        saved.delete(event.detail);
        complete.delete(event.detail);
      } else clearSaved();
      update();
    }, { signal });
    window.addEventListener(savedAudioUpdated, event => {
      const coverage: RecordingCoverage = (event as CustomEvent).detail;
      const previous = saved.get(coverage.uri);
      saved.set(coverage.uri, coverage);
      if (!previous) void matchRecordingRows(songs, read?.signal ?? signal);
      if (!!previous?.sealed === !!coverage.sealed) return schedule();
      if (coverage.sealed) complete.add(coverage.uri);
      else complete.delete(coverage.uri);
      update();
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
        const records = await recordedTracksByKey();
        if (current.aborted) return;
        songs = playlist.tracks.filter(t => /^spotify:(track|local):/.test(t.uri));
        durations.clear();
        byUid.clear();
        for (const song of songs) {
          durations.set(song.uri, song.duration);
          if (song.uid) byUid.set(song.uid, song.uri);
        }
        clearSaved();
        const legacy = [];
        for (const item of records.values()) {
          saved.set(item.key, item.coverage);
          if (durations.has(item.key) && !durations.get(item.key)) durations.set(item.key, item.duration);
          if (item.coverage.sealed) complete.add(item.key);
          else if (item.version !== 4) {
            const duration = durations.get(item.key) || item.duration;
            if (duration && couldBeComplete(item.coverage.frames, duration, item.coverage.sampleRate))
              legacy.push({ item, duration });
          }
        }
        reportRows = true;
        update();
        await matchRecordingRows(songs, current);
        if (current.aborted) return;
        // Only legacy seal checks depend on most-recent-first ordering.
        if (legacy.length) {
          const keys = new Set<string>();
          for (const song of songs) keys.add(recordingKey(song.uri));
          legacy.sort((a, b) => b.item.savedAt - a.item.savedAt);
          for (const { item, duration } of legacy) {
            if (current.aborted) return;
            if (!keys.has(item.key)) continue;
            if (await isRecordingComplete(item.key, duration).catch(() => false) && !current.aborted && saved.get(item.key) === item.coverage) {
              item.coverage.sealed = true;
              complete.add(item.key);
              indexRecording(item);
            }
          }
          if (current.aborted) return;
        }
        update();
        if (shouldRetryMatches(songs, records, complete, attempt))
          retry = window.setTimeout(() => void reload(1), 65_000);
      } catch {
        if (current.aborted) return;
        logDiagnostic?.("creator", "playlist-recording-refresh-failed", { attempt });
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
