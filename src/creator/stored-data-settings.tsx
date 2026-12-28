import { ignoreFailure } from "../ignore-failure";
import { useCommittedRef } from "../component-refs";
import { formatBytes, StoredDataItem, type SelectionModifiers } from "./stored-data-item";
import { cancelEvent, listen, preventDefault, stopPropagation } from "../listen";
import { Dropdown } from "../dropdown";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Search, ListMusic, X } from "lucide-react";
import { SettingRow } from "../lyssna/setting-row";
import { Toggle } from "../lyssna/toggle";
import { playlistFiles, readRecordedPlaylist, type RecordedPlaylist } from "./playlist-library";
import { useStoredList, type Entry } from "./use-stored-list";
import { matchRecordingRows } from "./recording-identity";
import { exportStored } from "./stored-export";
import { cacheRecordedSongs, clearRecordedSongDetails } from "./recording-store";
import { savedAudioCleared, type RecordedSongInfo, savedAudioUpdated,
  clearRecordedAudio, clearV1RecordedAudio, listRecordedTracks, savedAudioBytes } from "./captured-replay";
import type { Host } from "../host";
import { artistLabel, playlistId, spotifySongKey, spotifySongUri } from "../spotify-song";
import { clearMotionArtworkCache, removeMotionArtworkCache } from "../motion-artwork";
import { cachedMotionArtworkBytes, listStoredMotionArtwork, motionArtworkBudget } from "../motion-artwork-storage";
import { stopCreatorCaptures } from "./capture-sessions";
import { recordingExportEnabled, recordingFormatOptions, type RecordingFormat } from "./recording-export";
import { within } from "../request-timeout";
import { FeedbackNotice, type ReportFeedback } from "../feedback-notice";

let coverHelp: string | undefined;
const rows = [
  { id: "audio", label: "Saved audio", help: "Recordings saved on this device for playback and export.", bytes: savedAudioBytes, clear: clearRecordedAudio, list: listRecordedTracks },
  {
    id: "cover", label: "Animated cover art",
    get help() {
      return coverHelp ??= `Up to ${formatBytes(motionArtworkBudget)} of animated covers saved on this device for reuse across restarts.`;
    },
    bytes: cachedMotionArtworkBytes, clear: clearMotionArtworkCache, list: listStoredMotionArtwork,
  },
] as const;

type Cache = (typeof rows)[number];
type CacheId = Cache["id"];
const pageSize = 24;
type Deletion = { row: Cache; details?: boolean; items?: Entry[]; v1?: boolean; title?: string };

// Scrolling, filtering and reopening the panel can change the requested page
// while Spotify is responding. Finish and persist that batch before starting another.
type SongBatch = Map<string, RecordedSongInfo | undefined>;
let detailsRequest: Promise<SongBatch> | undefined;
let detailsGeneration = 0;
let nextLookup = 0;
let singlesUntil = 0;

async function loadDetails(host: Host, keys: string[], generation: number): Promise<SongBatch> {
  const found: SongBatch = new Map();
  const ids = keys.map(key => spotifySongKey(key)!);
  const tracks = Date.now() < singlesUntil ? undefined : await within(host.lookupTracks(ids), 5000);
  if (generation !== detailsGeneration) return found;
  const single = !tracks?.some(Boolean);
  if (single && Date.now() >= singlesUntil) singlesUntil = Date.now() + 60_000;
  for (let index = 0; index < (single ? 1 : keys.length); index++) {
    const uri = keys[index];
    const track = single ? await within(host.lookupTrack(ids[index]), 4000) : tracks?.[index];
    if (!track && !single) continue;
    found.set(uri, track && { uri, title: track.name, artists: artistLabel(track.artists),
      album: track.album?.name, cover: track.album?.images?.findLast(image => image.url)?.url, duration: track.duration_ms });
  }
  const labels = [...found.values()].filter((song): song is RecordedSongInfo => !!song);
  nextLookup = Date.now() + (labels.length ? 500 : 5000);
  if (labels.length && generation === detailsGeneration) await cacheRecordedSongs(labels).catch(ignoreFailure);
  return found;
}

export function StoredDataSettings({ host, notice, reduceMotion, removeRecording, playlistProgress, setPlaylistProgress }: {
  playlistProgress: boolean; setPlaylistProgress(enabled: boolean): void;
  host: Host; notice: ReportFeedback; reduceMotion: boolean; removeRecording(uri: string): Promise<void>;
}) {
  const [busy, setBusy] = useState<string>();
  const [singleBusy, setSingleBusy] = useState(false);
  const [sizes, setSizes] = useState<Partial<Record<CacheId, number | null>>>({});
  const [revision, refresh] = useState(0);
  const [recordingRevision, refreshAudio] = useState(0);
  const [query, setQuery] = useState("");
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [songs, setSongs] = useState<SongBatch>(() => new Map());
  const [selected, setSelected] = useState<Cache>();
  const [entries, setEntries] = useState<Entry[] | null>();
  const [limit, setLimit] = useState(pageSize);
  const [format, setFormat] = useState<RecordingFormat>("flac");
  const confirm = useRef<HTMLDialogElement>(null);
  const [deletion, setDeletion] = useState<Deletion>();
  const [checked, setChecked] = useState(() => new Set<string>());
  const anchor = useRef<string | undefined>(undefined);
  const [sort, setSort] = useState("recent");
  const sentinel = useRef<HTMLDivElement>(null);
  const exporting = useRef<AbortController | undefined>(undefined);
  const [link, setLink] = useState(() => playlistId(host.viewLocation() ?? "") ?? "");
  const [playlist, setPlaylist] = useState<RecordedPlaylist>();
  const [loading, setLoading] = useState(false);
  const lookup = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { lookup.current?.abort(); }, []);
  const audio = selected?.id === "audio";
  const removeItem = useCallback((entry: Entry, title: string) => {
    if (selected) setDeletion({ row: selected, items: [entry], title });
  }, [selected]);
  const { ordered, sorted, chosen, searching, pending, unavailable, batchKeys } = useStoredList({
    entries, playlist, songs, audio, sort, query, limit, checked,
  });
  function selectAll(all: boolean) {
    anchor.current = all ? sorted[0]?.key : undefined;
    setChecked(new Set(all ? sorted.map(item => item.key) : []));
  }
  const displayed = useCommittedRef(sorted);
  const selectRow = useCallback((index: number, { shiftKey, ctrlKey, metaKey }: SelectionModifiers) => {
    const items = displayed.current;
    const toggle = ctrlKey || metaKey;
    const key = items[index].key;
    // Resolve the anchor in the current sort order, including rows still offscreen.
    const start = shiftKey ? items.findIndex(item => item.key === anchor.current) : -1;
    if (start === -1) anchor.current = key;
    setChecked(previous => {
      const next = new Set(toggle ? previous : []);
      if (start !== -1) {
        for (let i = Math.min(start, index); i <= Math.max(start, index); i++) next.add(items[i].key);
      } else if (!toggle || !next.delete(key)) next.add(key);
      return next;
    });
  }, [displayed]);
  useEffect(() => {
    if (!batchKeys || busy) return;
    let active = true;
    const generation = detailsGeneration;
    const collect = () => {
      const request: Promise<SongBatch> = detailsRequest ??= loadDetails(host, batchKeys.split(","), generation)
        .catch(() => {
          nextLookup = Date.now() + 5000;
          return new Map([[batchKeys.split(",")[0], undefined]]);
        })
        .finally(() => { if (detailsRequest === request) detailsRequest = undefined; });
      void request.then(found => {
        if (active && generation === detailsGeneration) setSongs(previous => {
          const next = new Map(previous);
          for (const [key, song] of found) next.set(key, song);
          return next;
        });
      });
    };
    const timer = detailsRequest ? undefined : window.setTimeout(collect, Math.max(0, nextLookup - Date.now()));
    if (detailsRequest) collect();
    return () => { active = false; window.clearTimeout(timer); };
  }, [batchKeys, host, busy, songs]);
  useEffect(() => {
    const removed = (event: Event) => {
      const uri = (event as CustomEvent<string>).detail;
      setSongs(previous => {
        if (!uri) return new Map();
        if (!previous.has(uri)) return previous;
        const next = new Map(previous);
        next.delete(uri);
        return next;
      });
      setEntries(previous => audio && previous ? previous.filter(item => uri && item.key !== uri) : previous);
    };
    return listen(window, savedAudioCleared, removed);
  }, [audio]);
  useEffect(() => {
    const element = sentinel.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) setLimit(value => value + pageSize);
    }, { root: element.closest(".lyrics-settings-scroll"), rootMargin: "700px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [sorted, limit]);
  useEffect(() => {
    if (deletion) confirm.current?.showModal();
  }, [deletion]);
  const confirmTitle = useId();
  const confirmDescription = useId();
  useEffect(() => {
    let active = true;
    for (const row of rows) {
      void Promise.resolve().then(row.bytes).catch(() => null).then((bytes) => {
        if (active) setSizes((previous) => ({ ...previous, [row.id]: bytes }));
      });
    }
    return () => { active = false; };
  }, [revision]);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    void selected.list().then(
      (items) => {
        if (!active) return;
        setEntries(items);
        if (audio && items.every(item => item.bytes !== undefined)) {
          const bytes = items.reduce((total, item) => total + (item.bytes ?? 0), 0);
          setSizes(previous => previous.audio === bytes ? previous : { ...previous, audio: bytes });
        }
      },
      () => { if (active) setEntries(null); },
    );
    return () => { active = false; };
  }, [selected, revision, recordingRevision, audio && sizes.audio === undefined]);
  useEffect(() => {
    if (!audio || busy) return;
    let timer = 0;
    const changed = () => {
      if (!timer) timer = window.setTimeout(() => {
        timer = 0;
        refreshAudio(value => value + 1);
      }, 3000);
    };
    window.addEventListener(savedAudioUpdated, changed);
    return () => { window.clearTimeout(timer); window.removeEventListener(savedAudioUpdated, changed); };
  }, [audio, busy]);

  function manage(row: Cache) {
    resetPlaylist();
    setEntries(undefined);
    setQuery("");
    setShowPlaylist(false);
    setSongs(new Map());
    setLimit(pageSize);
    setSelected(selected === row ? undefined : row);
  }

  function resetPlaylist() {
    lookup.current?.abort();
    setLoading(false);
    selectAll(false);
    setPlaylist(undefined);
    setLimit(pageSize);
    setSort("recent");
  }

  async function filterPlaylist() {
    const id = playlistId(link);
    if (!id) return notice("Enter a Spotify playlist link.", "error");
    resetPlaylist();
    const request = lookup.current = new AbortController();
    setLoading(true);
    try {
      const result = await readRecordedPlaylist(id, request.signal);
      await matchRecordingRows(result.tracks, request.signal);
      if (!request.signal.aborted) {
        setPlaylist(result);
        setSort("playlist");
      }
    } catch {
      if (!request.signal.aborted) notice("Couldn't load this playlist.", "error");
    } finally { if (!request.signal.aborted) setLoading(false); }
  }

  async function batch(items: Entry[], list?: RecordedPlaylist) {
    const controller = exporting.current = new AbortController();
    await runExport(async () => {
      try {
        const files = list ? playlistFiles(list, new Map(items.map(item => [item.key, item]))) : items;
        const result = await exportStored(host, files, selected?.id === "cover" ? "cover" : format, controller, list);
        notice(`${result.count} exported. ${result.skipped} skipped.`, result.skipped ? "warning" : "success");
      } catch (error) {
        if (!controller.signal.aborted) throw error;
        notice("Export cancelled.");
      } finally { exporting.current = undefined; }
    });
  }

  async function updateStorage({ row, items, v1, details }: Deletion) {
    if (details) {
      setBusy("details");
      detailsGeneration++;
      detailsRequest = undefined;
      if (audio) manage(selected);
      setSongs(new Map());
      try {
        await clearRecordedSongDetails();
        notice("Recording details cleared. Your audio is unchanged.", "success");
      } catch {
        notice("Couldn't clear recording details.", "error");
      } finally { setBusy(undefined); }
      return;
    }
    setBusy(row.id);
    notice("");
    try {
      if (items) {
        const failed = new Set<string>();
        for (const item of items) {
          try { await (row.id === "audio" ? removeRecording(item.key) : removeMotionArtworkCache(item.key)); }
          catch { failed.add(item.key); }
        }
        setChecked(previous => {
          const next = new Set(previous);
          for (const item of items) if (!failed.has(item.key)) next.delete(item.key);
          return next;
        });
        notice(`${items.length - failed.size} deleted.` + (failed.size ? ` ${failed.size} failed.` : ""), failed.size ? "warning" : "success");
      } else {
        if (row.id === "audio") await stopCreatorCaptures();
        if (v1) await clearV1RecordedAudio();
        else await row.clear();
        if (selected === row) selectAll(false);
        notice(v1 ? "v1 recordings cleared." : `${row.label} cleared.`, "success");
      }
    } catch {
      notice(`Couldn't clear ${row.label.toLowerCase()}.`, "error");
    } finally {
      refresh((value) => value + 1);
      setBusy(undefined);
    }
  }

  const runExport = useCallback(async (job: () => Promise<void>, single = false) => {
    if (single) setSingleBusy(true);
    else setBusy("export");
    notice("");
    try { await job(); }
    catch (error) { notice(error instanceof Error ? error.message : "Couldn’t export the saved item.", "error"); }
    finally { if (single) setSingleBusy(false); else setBusy(undefined); }
  }, [notice]);

  const play = useCallback(async (uri: string) => {
    notice("");
    try { await host.playTrack(uri); }
    catch { notice("Couldn't start playback in Spotify.", "error"); }
  }, [host, notice]);

  // Read shared host state once per list render, even when most rows
  // still need metadata. Only pass the matching row its fallback image.
  const visible = sorted.length > limit ? sorted.slice(0, limit) : sorted;
  const canExport = !!entries?.length && recordingExportEnabled();
  const current = audio && visible.some(item => !item.track?.cover) ? host.track() : null;
  const playing = current && spotifySongUri(current.id);

  return <>
    <div className="lyrics-settings-group">
    {rows.map((row) => <SettingRow key={row.id} label={row.label} help={row.help}>
      <div className="settings-actions">
        <span className="stored-data-size" aria-live="polite">{formatBytes(sizes[row.id])}</span>
        <button type="button" className="pill outline" aria-expanded={selected === row} disabled={!!busy}
          onClick={() => manage(row)}>{selected === row ? "Hide" : "Manage"}</button>
        <button type="button" className="pill outline" aria-label={`Clear ${row.label.toLowerCase()}`} disabled={!!busy}
          onClick={() => setDeletion({ row })}>{busy === row.id ? "Deleting..." : "Clear"}</button>
      </div>
    </SettingRow>)}
    <SettingRow key="recording_details_cache" settingId="recording_details_cache" label="Recording details cache"
      help="Track names, artists, albums and cover links saved with recordings. Clearing these keeps your audio and reloads details when you browse saved audio.">
      <button type="button" className="pill outline" disabled={!!busy} aria-label="Clear recording details cache"
        onClick={() => setDeletion({ row: rows[0], details: true })}>{busy === "details" ? "Clearing..." : "Clear"}</button>
    </SettingRow>
    <SettingRow key="playlist_recording_progress" settingId="playlist_recording_progress" label="Playlist recording progress"
      help="Show recording progress on playlists. Releases with the same ISRC can share saved audio.">
      <Toggle label="Playlist recording progress" checked={playlistProgress} disabled={!!busy} onChange={value => {
        if (!value) { resetPlaylist(); setShowPlaylist(false); }
        setPlaylistProgress(value);
      }} />
    </SettingRow>
    </div>
    {selected && <section className="stored-data-items" aria-label={selected.label}
      onKeyDown={event => {
        if (busy || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "a" ||
            (event.target as Element).closest("input, [role=combobox]")) return;
        cancelEvent(event);
        selectAll(true);
      }}>
      <div className="stored-data-heading">
        <h3>{selected.label}{entries && ` (${sorted.length})`}</h3>
        <Dropdown className="settings-select" aria-label="Sort saved items" value={sort} disabled={!!busy}
          onChange={value => { setSort(value); setLimit(pageSize); }}
          options={[
            ...(playlist ? [["playlist", "Playlist order"]] as const : []),
            ["recent", audio ? "Last recorded" : "Last used"],
            ["old", "Oldest first"],
            ["size", "Largest first"],
            ["small", "Smallest first"],
            ...(audio ? [["complete", "Most recorded"], ["partial", "Least recorded"]] as const : []),
          ]} />
        {audio && entries?.some((entry) => entry.version === 1) &&
          <button type="button" className="pill outline" disabled={!!busy} onClick={() => setDeletion({ row: selected, v1: true })}>Clear v1 recordings</button>}
      </div>
      {entries?.length ? <>
        {audio && <div className="stored-data-toolbar">
          <Search size={16} aria-hidden="true" />
          <input type="text" aria-label="Search saved audio" placeholder="Search by song, artist or album" value={query}
            disabled={!!busy} onChange={event => { setQuery(event.target.value); selectAll(false); setLimit(pageSize); }} />
          {query && <button type="button" className="pill outline" aria-label="Clear search" disabled={!!busy}
            onClick={() => { setQuery(""); selectAll(false); setLimit(pageSize); }}><X size={15} /></button>}
          {playlistProgress && <button type="button" className="pill outline" aria-expanded={showPlaylist} disabled={!!busy}
            onClick={() => { if (showPlaylist && (playlist || loading)) resetPlaylist(); setShowPlaylist(!showPlaylist); }}>
            <ListMusic size={16} aria-hidden="true" />Playlist</button>}
        </div>}
        {playlistProgress && showPlaylist && audio && <div className="stored-data-toolbar">
          <input type="text" aria-label="Spotify playlist link" placeholder="Paste a Spotify playlist link" value={link}
            disabled={!!busy} onChange={event => { resetPlaylist(); setLink(event.target.value); }}
            onKeyDown={event => { if (event.key === "Enter") { preventDefault(event); void filterPlaylist(); } }} />
          <button type="button" className="pill outline" disabled={!!busy || loading} onClick={() => void filterPlaylist()}>
            {loading ? "Loading..." : "View playlist"}</button>
          {playlist && <button type="button" className="pill outline" disabled={!!busy} onClick={resetPlaylist}>Show all</button>}
          {playlist && <strong>{playlist.name} · {ordered.length} saved tracks including partial recordings</strong>}
        </div>}
        {searching && (pending > 0 ? <p role="status">Looking up song details ({ordered.length - pending}/{ordered.length})...</p>
          : unavailable && <p role="status">Some song details are unavailable. You can still search by track ID.</p>)}
        <div className="stored-data-toolbar stored-data-selection">
          <button type="button" className="pill outline" disabled={!!busy || !sorted.length}
            onClick={() => selectAll(true)}>Select all</button>
          {!!chosen.length && <button type="button" className="pill outline" disabled={!!busy}
            onClick={() => selectAll(false)}>Clear selection</button>}
          <span className="stored-data-count" role="status">{chosen.length ? chosen.length + " selected" : ""}</span>
          {canExport && <>
            {audio && <Dropdown className="settings-select" aria-label="Batch export format"
              value={format} disabled={!!busy} onChange={choice => setFormat(choice as RecordingFormat)}
              options={recordingFormatOptions} />}
            <button type="button" className="pill outline" disabled={!!busy || !sorted.length}
              onClick={() => void batch(chosen.length ? chosen : sorted, chosen.length || searching ? undefined : playlist)}>
              {chosen.length ? "Export selected" : searching ? "Export results" : playlist ? "Export full songs + playlist" : "Export all"}</button>
          </>}
          {!!chosen.length && <button type="button" className="pill outline" disabled={!!busy}
            onClick={() => setDeletion({ row: selected, items: chosen })}>Delete selected</button>}
          {busy === "export" && exporting.current && <button type="button" className="pill outline" onClick={() => exporting.current?.abort()}>Cancel export</button>}
        </div>
        {!!sorted.length && <ul>{visible.map((entry, index) => <StoredDataItem key={entry.key} host={host}
          checked={checked.has(entry.key)} check={selectRow} index={index} canExport={canExport}
          fallbackCover={entry.key === playing ? current?.cover : undefined}
          audio={audio} entry={entry} busy={!!busy} exportBusy={singleBusy || (!!busy && busy !== "export")} format={format} reduceMotion={reduceMotion} changeFormat={setFormat}
          remove={removeItem} runExport={runExport} play={play} />)}</ul>}
        {!sorted.length && (!searching || !pending) && <p role="status">{searching ? "No matching songs." : "No saved recordings in this playlist."}</p>}
        {sorted.length > limit && <div ref={sentinel} role="status">Loading more...</div>}
      </> : entries === null ? <FeedbackNotice tone="error">Couldn’t list saved items.</FeedbackNotice>
        : <p role="status">{entries === undefined ? "Loading saved items…" : "No saved items."}</p>}
    </section>}
    <dialog ref={confirm} className="dialog load-ttml settings-reset-dialog" onClose={() => setDeletion(undefined)}
      aria-labelledby={confirmTitle} aria-describedby={confirmDescription}
      onCancel={stopPropagation} onKeyDown={stopPropagation}>
      <header className="load-ttml-head"><h2 id={confirmTitle}>{deletion?.details ? "Clear recording details?" : deletion?.items ? "Delete selected items?" :
        deletion?.v1 ? "Clear v1 recordings?" : `Clear all ${deletion?.row.label.toLowerCase()}?`}</h2></header>
      <div className="load-ttml-body">
        {deletion?.details ? <p id={confirmDescription}>Your recordings stay on this device. Spotify will reload track details the next time you browse them.</p> :
        <p id={confirmDescription}>This permanently deletes {deletion?.items
          ? deletion.title ? `"${deletion.title}"` : `${deletion.items.length} selected items`
          : deletion?.v1 ? "all v1 audio recordings" : `all ${deletion?.row.label.toLowerCase()}`} from this device.
          {deletion?.items && deletion.row.id === "audio" && " Other releases sharing this audio will also lose access."}</p>}
        <div className="load-ttml-actions settings-reset-actions">
          <button type="button" autoFocus onClick={() => confirm.current?.close()}>Cancel</button>
          <button type="button" onClick={() => {
            confirm.current?.close();
            if (deletion) void updateStorage(deletion);
          }}>{deletion?.details ? "Clear details" : deletion?.items ? "Delete" : deletion?.v1 ? "Clear v1 recordings" : "Clear all"}</button>
        </div>
      </div>
    </dialog>
  </>;
}
