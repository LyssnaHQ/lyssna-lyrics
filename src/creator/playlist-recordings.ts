import type { Host } from "../host";
import { Spicetify } from "../enhancements/compat";
import { rowSelector, spotifyTrackRow } from "../enhancements/features/unavailableTrackMenu";
import { couldBeComplete, isRecordingComplete, listRecordedTracks, recordingPercent, savedAudioCleared,
  savedAudioUpdated, type RecordingCoverage } from "./captured-replay";
import { exportStored, type RecordedPlaylist } from "./stored-export";
import { recordingExportEnabled } from "./recording-export";

type Row = { uri?: string; uid?: string; name?: string; artists?: { name?: string }[]; album?: { name?: string };
  duration?: { milliseconds?: number } | number; duration_ms?: number; addedAt?: string | number; added_at?: string;
  addedBy?: { uri?: string } | string; dateAdded?: number | string };
export function playlistId(input: string) {
  return /^(?:(?:https:\/\/open\.spotify\.com)?\/(?:intl-[^/]+\/)?playlist\/|spotify:playlist:)?([A-Za-z0-9]{22})(?:[/?#]|$)/.exec(input.trim())?.[1];
}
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

export type SavedTrack = Awaited<ReturnType<typeof listRecordedTracks>>[number];
export function playlistFiles(playlist: RecordedPlaylist, saved: Map<string, SavedTrack>) {
  return [...new Set(playlist.tracks.map(t => t.uri))].flatMap(uri => saved.get(uri) ?? []);
}

export function startPlaylistRecordings(host: Host) {
  let route: string | undefined;
  let cleanup: (() => void) | undefined;
  async function watch(id: string) {
    const abort = new AbortController();
    const { signal } = abort;
    let frame = 0;
    const header = document.createElement("div");
    header.style.cssText = "display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;white-space:nowrap";
    const status = document.createElement("span");
    header.append(status);
    const observer = new MutationObserver(records => {
      if (records.some(record => record.type === "attributes" ||
        [...record.addedNodes, ...record.removedNodes].some(node =>
          node instanceof Element && node !== header && !node.classList.contains("lyssna-recorded-ring")))) schedule();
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
    label.textContent = "Recorded";
    sort.append(label);
    sort.title = "Sort by recording progress";
    column.append(sort);
    let grid: HTMLElement | null = null;
    function detachColumn() {
      column.remove();
      const count = column.getAttribute("aria-colindex");
      if (grid && count && grid.getAttribute("aria-colcount") === count)
        grid.setAttribute("aria-colcount", String(Number(count) - 1));
      grid = null;
    }
    cleanup = () => {
      abort.abort();
      cancelAnimationFrame(frame);
      observer.disconnect();
      header.remove();
      detachColumn();
      markers.forEach(marker => marker.remove());
    };
    const [playlist, records] = await Promise.all([readRecordedPlaylist(id, signal), listRecordedTracks()]);
    if (signal.aborted) return;
    const main = host.mainView();
    if (!main) return;
    const durations = new Map(playlist.tracks.map(t => [t.uri, t.duration]));
    const saved = new Map<string, RecordingCoverage>();
    for (const item of records) {
      if (!durations.has(item.key)) continue;
      saved.set(item.key, item.coverage);
      if (!durations.get(item.key)) durations.set(item.key, item.duration);
    }
    const songs = playlist.tracks.filter(t => /^spotify:(track|local):/.test(t.uri));
    const complete = new Set<string>();
    function update() {
      complete.clear();
      for (const [key, entry] of saved) if (entry.sealed) complete.add(key);
      const count = songs.filter(t => complete.has(t.uri)).length;
      const label = count + "/" + songs.length + " recorded";
      if (status.textContent !== label) status.textContent = label;
      status.title = "Full songs saved on this device. Partial recordings are shown on each row.";
      schedule();
    }
    function schedule() {
      if (!frame && !signal.aborted) frame = requestAnimationFrame(paint);
    }
    function paint() {
      frame = 0;
      const actions = main?.querySelector('[data-testid="action-bar-row"]');
      if (actions && header.parentElement !== actions) actions.append(header);
      const stale = new Set(markers);
      let activeGrid: HTMLElement | null = null;
      for (const row of main!.querySelectorAll<HTMLElement>(rowSelector)) {
        const track = spotifyTrackRow(row);
        const uri = track?.uri ?? row.dataset.uri;
        if (!uri || !durations.has(uri) || (track?.context && track.context !== playlist.uri)) continue;
        const list = row.closest<HTMLElement>('[role="grid"]');
        if (!list || (activeGrid && list !== activeGrid)) continue;
        activeGrid = list;
        const entry = saved.get(uri);
        const percent = complete.has(uri) ? 100 : recordingPercent(entry, durations.get(uri) || 0, false) ?? 0;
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
        const label = percent + "% recorded";
        if (ring.title !== label) {
          ring.title = label;
          ring.setAttribute("aria-label", label);
          ring.style.setProperty("--recorded", percent + "%");
          ring.lastElementChild!.textContent = percent + "%";
        }
      }
      if (grid !== activeGrid) detachColumn();
      grid = activeGrid;
      const headings = grid?.querySelector(".main-trackList-trackListHeaderRow");
      if (grid && headings) {
        if (column.parentElement !== headings) headings.append(column);
        const count = headings.querySelectorAll(":scope > [role=columnheader]").length;
        if (column.getAttribute("aria-colindex") !== String(count)) column.setAttribute("aria-colindex", String(count));
        if (grid.getAttribute("aria-colcount") === String(count - 1)) grid.setAttribute("aria-colcount", String(count));
      }
      stale.forEach(marker => { marker.remove(); markers.delete(marker); });
    }
    if (recordingExportEnabled()) {
      const button = document.createElement("button");
      button.type = "button";
      button.style.cssText = "color:inherit;background:none;border:1px solid #8888;border-radius:18px;padding:6px 12px;font:inherit;cursor:pointer";
      button.textContent = "Export playlist";
      button.title = "Export full recordings as FLAC with M3U8 and JSON playlists";
      let job: AbortController | undefined;
      button.onclick = async () => {
        if (job) return;
        job = new AbortController();
        button.disabled = true;
        button.style.opacity = "0.5";
        try {
          const latest = await readRecordedPlaylist(id, job.signal);
          const files = playlistFiles(latest, new Map((await listRecordedTracks()).map(item => [item.key, item])));
          const result = await exportStored(host, files, "flac", job, latest);
          button.textContent = result.count + " exported" + (result.failed ? ", " + result.failed + " failed" : "");
        } catch (error) {
          button.textContent = job.signal.aborted ? "Cancelled" : error instanceof Error ? error.message : "Export failed";
        } finally {
          button.disabled = false;
          button.style.opacity = "";
          job = undefined;
          window.setTimeout(() => { if (!job) button.textContent = "Export playlist"; }, 3000);
        }
      };
      header.append(button);
    }
    window.addEventListener(savedAudioCleared, event => {
      if (event instanceof CustomEvent && event.detail) saved.delete(event.detail);
      else saved.clear();
      update();
    }, { signal });
    window.addEventListener(savedAudioUpdated, event => {
      const coverage: RecordingCoverage = (event as CustomEvent).detail;
      if (!durations.has(coverage.uri)) return;
      const wasFull = complete.has(coverage.uri);
      saved.set(coverage.uri, coverage);
      if (wasFull !== !!coverage.sealed) update();
      else schedule();
    }, { signal });
    observer.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["href", "data-uri", "aria-rowindex"] });
    update();
    // Older tracks may predate the seal. Inspect timing only near 100%.
    for (const item of records) {
      if (signal.aborted) break;
      const duration = durations.get(item.key) || item.duration;
      const { sealed, frames, sampleRate } = item.coverage;
      if (!saved.has(item.key) || sealed || !duration || !couldBeComplete(frames, duration, sampleRate)) continue;
      if (await isRecordingComplete(item.key, duration).catch(() => false) && saved.get(item.key) === item.coverage) {
        item.coverage.sealed = true;
        update();
      }
    }
  }
  function sync() {
    const id = playlistId(host.viewLocation() ?? "");
    if (route === id) return;
    cleanup?.();
    route = id;
    if (id) void watch(id).catch(() => {});
  }
  const stop = host.watchViewSwitch(source => { if (source === "route") sync(); });
  sync();
  return () => { stop(); cleanup?.(); };
}
