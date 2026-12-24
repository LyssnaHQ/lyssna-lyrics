import { Dropdown } from "../dropdown";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Download, ImageDown, Music2, Play, Trash2, Search, ListMusic, X } from "lucide-react";
import { SettingRow, Toggle } from "../lyssna/setting-row";
import { playlistFiles, readRecordedPlaylist } from "./playlist-recordings";
import { matchRecordingRows, recordingKey } from "./recording-identity";
import { exportStored, exportSingle, type RecordedPlaylist } from "./stored-export";
import { cacheRecordedSongs, clearRecordedSongDetails, savedAudioCleared, type RecordedSongInfo, previousPercent, recordingLabel, recordingPercent, savedAudioUpdated, type RecordingCoverage } from "./captured-replay";
import type { Host } from "../host";
import { localSongTags, playlistId, spotifySongKey } from "../spotify-song";
import { clearMotionArtworkCache, removeMotionArtworkCache } from "../motion-artwork";
import { cachedMotionArtworkBytes, listStoredMotionArtwork, motionArtworkBudget, readStoredMotionArtwork, type MotionArtworkTrack } from "../motion-artwork-storage";
import { stopCreatorCaptures } from "./capture-sessions";
import { clearRecordedAudio, clearV1RecordedAudio, listRecordedTracks, savedAudioBytes, type RecordingVersion } from "./captured-replay";
import { downloadStoredFile, recordingExportEnabled, recordingFormats, type RecordingFormat } from "./recording-export";
import { exportSpectrogram } from "./spectrogram-export";
import { within } from "./current-lyrics";
import { FeedbackNotice, type ReportFeedback } from "../feedback-notice";

function formatBytes(bytes: number | null | undefined) {
  if (bytes === undefined) return "Calculating…";
  if (bytes === null) return "Size unavailable";
  const megabytes = bytes / 1_000_000;
  if (megabytes > 0 && megabytes < 0.1) return `<${(0.1).toLocaleString()} MB`;
  return `${megabytes.toLocaleString(undefined, { maximumFractionDigits: 1 })} MB`;
}

const rows = [
  { id: "audio", label: "Saved audio", help: "Recordings saved on this device for playback and export.", bytes: savedAudioBytes, clear: clearRecordedAudio, list: listRecordedTracks },
  { id: "cover", label: "Animated cover art", help: `Up to ${formatBytes(motionArtworkBudget)} of animated covers saved on this device for reuse across restarts.`, bytes: cachedMotionArtworkBytes, clear: clearMotionArtworkCache, list: listStoredMotionArtwork },
] as const;

type Cache = (typeof rows)[number];
type CacheId = Cache["id"];
type Entry = { key: string; bytes?: number; version?: RecordingVersion; track?: MotionArtworkTrack;
  savedAt?: number; usedAt?: number; duration?: number; coverage?: RecordingCoverage };
const pageSize = 24;
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const timestamp = (item: Entry) => item.savedAt ?? item.usedAt ?? 0;
type Deletion = { row: Cache; details?: boolean; items?: Entry[]; v1?: boolean; title?: string };

function StoredMotionThumbnail({ entryKey, reduceMotion }: { entryKey: string; reduceMotion: boolean }) {
  const frame = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [source, setSource] = useState<string>();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    if (typeof IntersectionObserver !== "function") { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) { setReady(false); setSource(undefined); return; }
    let active = true;
    let url: string | undefined;
    void readStoredMotionArtwork(entryKey, { touch: false }).then((blob) => {
      if (active && blob) setSource(url = URL.createObjectURL(blob));
    }).catch(() => {});
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [entryKey, visible]);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (visible && !reduceMotion) void element.play().catch(() => {});
    else element.pause();
  }, [visible, reduceMotion, source]);
  return <span ref={frame} className="stored-data-motion" data-ready={ready || undefined}>
    {source && <video ref={video} src={source} muted loop playsInline preload="auto"
      onLoadedData={() => setReady(true)} onError={() => setReady(false)} />}
  </span>;
}

type SelectionModifiers = { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean };

function StoredDataItem({ host, cache, entry, busy, exportBusy, format, reduceMotion, changeFormat, remove, runExport, play, checked, check }: {
  host: Host; cache: Cache; entry: Entry; busy: boolean; exportBusy: boolean; format: RecordingFormat; reduceMotion: boolean;
  checked: boolean; check(event: SelectionModifiers): void;
  changeFormat(format: RecordingFormat): void; remove(title: string): void; runExport(job: () => Promise<void>): void; play(uri: string): void;
}) {
  const [details, setDetails] = useState<{ title: string; artists?: string; cover?: string;
    album?: string; playUri?: string }>();
  const [failedCover, setFailedCover] = useState<string>();
  const [albumId, extension] = entry.key.split(":");
  const albumUri = cache.id === "cover" && /^[A-Za-z0-9]{22}$/.test(albumId) ? `spotify:album:${albumId}` : undefined;
  const trackId = spotifySongKey(entry.key);
  const local = localSongTags(entry.key);
  useEffect(() => {
    let active = true;
    if (albumUri && !entry.track) {
      void within(host.lookupAlbumPreview(albumUri), 5000).then((album) => {
        if (active && album) setDetails({ title: album.track?.name ?? album.title, album: album.title,
          artists: album.artists?.map(({ name }) => name).join(", "), cover: album.cover, playUri: album.track?.uri });
      });
    }
    return () => { active = false; };
  }, [host, albumUri, entry.track, trackId]);
  const title = entry.track?.title || details?.title || local?.title || (cache.id === "cover" ? "Unknown album" : `Track ${trackId ?? entry.key}`);
  const album = entry.track?.album || details?.album;
  const artists = [entry.track?.artists || details?.artists || local?.artist, album && album !== title ? album : undefined]
    .filter(Boolean).join(" · ");
  const currentTrack = cache.id === "audio" && !entry.track?.cover ? host.track() : undefined;
  const cover = entry.track?.cover || details?.cover || (currentTrack?.id === trackId ? currentTrack?.cover : undefined);
  const playUri = trackId ? entry.key : entry.track?.uri || details?.playUri || albumUri;
  const playLabel = playUri === albumUri ? `Play album ${album ?? title} on Spotify` : `Play ${title} on Spotify`;
  const percent = entry.coverage?.sealed ? 100 : recordingPercent(entry.coverage, entry.duration || local?.duration || 0, false);
  const fileDetails = [cache.id === "cover" ? extension?.toUpperCase() : undefined, percent && recordingLabel(percent, previousPercent(entry.coverage, entry.duration || local?.duration || 0)),
    entry.bytes !== undefined ? formatBytes(entry.bytes) : undefined].filter(Boolean).join(" · ");
  const filename = [title === "Unknown album" ? albumId : title, artists].filter(Boolean).join(" - ");
  async function exportSpectrum() {
    const image = await exportSpectrogram(entry.key);
    downloadStoredFile(image, `${filename} - Spectrogram`, "png");
  }
  async function exportItem() {
    if (!recordingExportEnabled()) return;
    await exportSingle(host, {
      key: entry.key, duration: local?.duration ?? entry.duration,
      track: { title: cache.id === "cover" ? filename : title, artists: entry.track?.artists || details?.artists || local?.artist, cover },
    }, cache.id === "cover" ? "cover" : format, "saved");
  }
  return <li className="stored-data-item" data-checked={checked || undefined}
    onClick={event => {
      if (busy || (event.target as Element).closest("button, .stored-data-actions")) return;
      check(event);
    }}>
    <span className="load-ttml-art stored-data-art">
      <span className="stored-data-poster" aria-hidden="true">
        {cover && failedCover !== cover ? <img src={cover} alt="" loading="lazy" decoding="async" onError={() => setFailedCover(cover)} />
          : <Music2 size={18} />}
        {cache.id === "cover" && <StoredMotionThumbnail entryKey={entry.key} reduceMotion={reduceMotion} />}
      </span>
      {playUri && <button type="button" className="stored-data-play" disabled={busy} aria-label={playLabel}
        title={playLabel} onClick={() => play(playUri)}><Play size={17} fill="currentColor" aria-hidden="true" /></button>}
    </span>
    <div className="stored-data-track" role="button" tabIndex={busy ? -1 : 0}
      aria-pressed={checked} aria-disabled={busy} aria-label={`Select ${title}`}
      onKeyDown={event => {
        if (busy || (event.key !== " " && event.key !== "Enter")) return;
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) check(event);
      }}>
      <div className="stored-data-title">
        <strong title={title}>{title}</strong>
        {entry.version && <span className="stored-data-version">v{entry.version}</span>}
      </div>
      {(artists || fileDetails) && <small className="stored-data-meta">
        {artists && <span className="stored-data-artists" title={artists}>{artists}</span>}
        {fileDetails && <span className="stored-data-file-details">{fileDetails}</span>}
      </small>}
      {timestamp(entry) > 0 && <small className="stored-data-meta">
        {cache.id === "audio" ? "Recorded" : "Last used"} {dateLabel.format(timestamp(entry))}
      </small>}
    </div>
    <div className="load-ttml-row-actions stored-data-actions">
      {recordingExportEnabled() && <>
        {cache.id === "audio" && <Dropdown className="settings-select" aria-label={`Export format for ${title}`} value={format} disabled={exportBusy}
          onChange={choice => changeFormat(choice as RecordingFormat)}>
          {Object.entries(recordingFormats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Dropdown>}
        <button type="button" disabled={exportBusy} title={cache.id === "audio" ? "Export audio" : "Export cover"}
          aria-label={`Export ${title}`} onClick={() => runExport(exportItem)}><Download size={15} aria-hidden="true" /></button>
        {cache.id === "audio" && <button type="button" disabled={busy || exportBusy} title="Export spectrogram"
          aria-label={`Export spectrogram for ${title}`} onClick={() => runExport(exportSpectrum)}><ImageDown size={15} aria-hidden="true" /></button>}
      </>}
      <button type="button" className="stored-data-delete" disabled={busy} title="Delete" aria-label={`Delete ${title}`}
        onClick={() => remove(title)}><Trash2 size={15} aria-hidden="true" /></button>
    </div>
  </li>;
}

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
    found.set(uri, track && { uri, title: track.name, artists: track.artists.map(a => a.name).join(", "),
      album: track.album?.name, cover: track.album?.images?.findLast(image => image.url)?.url, duration: track.duration_ms });
  }
  const labels = [...found.values()].filter((song): song is RecordedSongInfo => !!song);
  nextLookup = Date.now() + (labels.length ? 500 : 5000);
  if (labels.length && generation === detailsGeneration) await cacheRecordedSongs(labels).catch(() => {});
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
  const [songs, setSongs] = useState(new Map<string, RecordedSongInfo | undefined>());
  const [selected, setSelected] = useState<Cache>();
  const [entries, setEntries] = useState<Entry[] | null>();
  const [limit, setLimit] = useState(pageSize);
  const [format, setFormat] = useState<RecordingFormat>("flac");
  const confirm = useRef<HTMLDialogElement>(null);
  const [deletion, setDeletion] = useState<Deletion>();
  const [checked, setChecked] = useState(new Set<string>());
  const anchor = useRef<string | undefined>(undefined);
  const [sort, setSort] = useState("recent");
  const sentinel = useRef<HTMLDivElement>(null);
  const exporting = useRef<AbortController | undefined>(undefined);
  const [link, setLink] = useState(() => playlistId(host.viewLocation() ?? "") ?? "");
  const [playlist, setPlaylist] = useState<RecordedPlaylist>();
  const [loading, setLoading] = useState(false);
  const lookup = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => { lookup.current?.abort(); }, []);
  const positions = useMemo(() => {
    const order = new Map<string, number>();
    for (const t of playlist?.tracks ?? []) {
      const key = recordingKey(t.uri);
      if (!order.has(key)) order.set(key, t.position);
    }
    return order;
  }, [playlist]);
  const playlistSongs = useMemo(() => new Map(playlist?.tracks.map(t => [recordingKey(t.uri), t])), [playlist]);
  const ordered = useMemo(() => {
    const list = (entries ?? []).filter(item => !playlist || positions.has(item.key)).map(item => {
      if (selected?.id !== "audio") return item;
      const song = songs.get(item.key);
      const track = item.track ?? song;
      const duration = playlistSongs.get(item.key)?.duration || item.duration || song?.duration || localSongTags(item.key)?.duration;
      return { ...item, duration, track };
    });
    return list.sort((a, b) => {
      if (sort === "playlist") return positions.get(a.key)! - positions.get(b.key)!;
      if (sort === "complete" || sort === "partial") {
        const score = (entry: Entry) => entry.coverage?.sealed ? 100 :
          recordingPercent(entry.coverage, entry.duration || 0, false);
        const left = score(a), right = score(b);
        if (left == null || right == null) return Number(left == null) - Number(right == null);
        return (sort === "complete" ? -1 : 1) * (left - right);
      }
      const aValue = sort === "size" || sort === "small" ? a.bytes : timestamp(a) || undefined;
      const bValue = sort === "size" || sort === "small" ? b.bytes : timestamp(b) || undefined;
      if (aValue === undefined || bValue === undefined) return Number(aValue === undefined) - Number(bValue === undefined);
      return (sort === "old" || sort === "small" ? 1 : -1) * (aValue - bValue);
    });
  }, [sort, entries, positions, playlist, playlistSongs, songs, selected]);
  const searching = !!query.trim();
  const sorted = useMemo(() => {
    if (!searching) return ordered;
    const terms = fold(query.trim()).split(/\s+/);
    return ordered.filter(item => {
      const local = localSongTags(item.key);
      const song = item.track ?? playlistSongs.get(item.key);
      const text = fold([item.key, song?.title, song?.artists, song?.album, local?.title, local?.artist, local?.album].join(" "));
      return terms.every(term => text.includes(term));
    });
  }, [query, searching, ordered, playlistSongs]);
  const chosen = sorted.filter(item => checked.has(item.key));
  function selectAll(all: boolean) {
    anchor.current = all ? sorted[0]?.key : undefined;
    setChecked(new Set(all ? sorted.map(item => item.key) : []));
  }
  function selectRow(index: number, { shiftKey, ctrlKey, metaKey }: SelectionModifiers) {
    const toggle = ctrlKey || metaKey;
    const key = sorted[index].key;
    // Resolve the anchor in the current sort order, including rows still offscreen.
    const start = shiftKey ? sorted.findIndex(item => item.key === anchor.current) : -1;
    if (start === -1) anchor.current = key;
    setChecked(previous => {
      const next = new Set(toggle ? previous : []);
      if (start !== -1) {
        for (let i = Math.min(start, index); i <= Math.max(start, index); i++) next.add(sorted[i].key);
      } else if (!toggle || !next.delete(key)) next.add(key);
      return next;
    });
  }
  // Keep ordinary browsing lazy. Only a search or coverage sort needs offscreen metadata.
  const needsDuration = sort === "complete" || sort === "partial";
  const pending = selected?.id === "audio" ? ordered.filter((item, index) =>
    !item.track && !songs.has(item.key) && item.key.startsWith("spotify:track:") &&
    (index < limit || searching || (needsDuration && !item.coverage?.sealed && !item.duration))) : [];
  const unavailable = searching && ordered.some(item => !item.track && !playlistSongs.has(item.key) &&
    songs.has(item.key) && !songs.get(item.key));
  const batchKeys = pending.slice(0, 50).map(item => item.key).join(",");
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
        if (active && generation === detailsGeneration) setSongs(previous => new Map([...previous, ...found]));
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
      setEntries(previous => selected?.id === "audio" && previous ? previous.filter(item => uri && item.key !== uri) : previous);
    };
    window.addEventListener(savedAudioCleared, removed);
    return () => window.removeEventListener(savedAudioCleared, removed);
  }, [selected]);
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
        if (selected.id === "audio" && items.every(item => item.bytes !== undefined)) {
          const audio = items.reduce((total, item) => total + (item.bytes ?? 0), 0);
          setSizes(previous => previous.audio === audio ? previous : { ...previous, audio });
        }
      },
      () => { if (active) setEntries(null); },
    );
    return () => { active = false; };
  }, [selected, revision, recordingRevision, sizes.audio === undefined]);
  useEffect(() => {
    if (selected?.id !== "audio" || busy) return;
    let timer = 0;
    const changed = () => {
      if (!timer) timer = window.setTimeout(() => {
        timer = 0;
        refreshAudio(value => value + 1);
      }, 3000);
    };
    window.addEventListener(savedAudioUpdated, changed);
    return () => { window.clearTimeout(timer); window.removeEventListener(savedAudioUpdated, changed); };
  }, [selected, busy]);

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
      if (selected?.id === "audio") manage(selected);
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

  async function runExport(job: () => Promise<void>, single = false) {
    if (single) setSingleBusy(true);
    else setBusy("export");
    notice("");
    try { await job(); }
    catch (error) { notice(error instanceof Error ? error.message : "Couldn’t export the saved item.", "error"); }
    finally { if (single) setSingleBusy(false); else setBusy(undefined); }
  }

  async function play(uri: string) {
    notice("");
    try { await host.playTrack(uri); }
    catch { notice("Couldn't start playback in Spotify.", "error"); }
  }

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
        event.preventDefault();
        event.stopPropagation();
        selectAll(true);
      }}>
      <div className="stored-data-heading">
        <h3>{selected.label}{entries && ` (${sorted.length})`}</h3>
        <Dropdown className="settings-select" aria-label="Sort saved items" value={sort} disabled={!!busy}
          onChange={value => { setSort(value); setLimit(pageSize); }}>
          {playlist && <option value="playlist">Playlist order</option>}
          <option value="recent">{selected.id === "audio" ? "Last recorded" : "Last used"}</option>
          <option value="old">Oldest first</option>
          <option value="size">Largest first</option>
          <option value="small">Smallest first</option>
          {selected.id === "audio" && <option value="complete">Most recorded</option>}
          {selected.id === "audio" && <option value="partial">Least recorded</option>}
        </Dropdown>
        {selected.id === "audio" && entries?.some((entry) => entry.version === 1) &&
          <button type="button" className="pill outline" disabled={!!busy} onClick={() => setDeletion({ row: selected, v1: true })}>Clear v1 recordings</button>}
      </div>
      {entries?.length ? <>
        {selected.id === "audio" && <div className="stored-data-toolbar">
          <Search size={16} aria-hidden="true" />
          <input type="text" aria-label="Search saved audio" placeholder="Search by song, artist or album" value={query}
            disabled={!!busy} onChange={event => { setQuery(event.target.value); selectAll(false); setLimit(pageSize); }} />
          {query && <button type="button" className="pill outline" aria-label="Clear search" disabled={!!busy}
            onClick={() => { setQuery(""); selectAll(false); setLimit(pageSize); }}><X size={15} /></button>}
          {playlistProgress && <button type="button" className="pill outline" aria-expanded={showPlaylist} disabled={!!busy}
            onClick={() => { if (showPlaylist && (playlist || loading)) resetPlaylist(); setShowPlaylist(!showPlaylist); }}>
            <ListMusic size={16} aria-hidden="true" />Playlist</button>}
        </div>}
        {playlistProgress && showPlaylist && selected.id === "audio" && <div className="stored-data-toolbar">
          <input type="text" aria-label="Spotify playlist link" placeholder="Paste a Spotify playlist link" value={link}
            disabled={!!busy} onChange={event => { resetPlaylist(); setLink(event.target.value); }}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void filterPlaylist(); } }} />
          <button type="button" className="pill outline" disabled={!!busy || loading} onClick={() => void filterPlaylist()}>
            {loading ? "Loading..." : "View playlist"}</button>
          {playlist && <button type="button" className="pill outline" disabled={!!busy} onClick={resetPlaylist}>Show all</button>}
          {playlist && <strong>{playlist.name} · {ordered.length} saved tracks including partial recordings</strong>}
        </div>}
        {searching && (pending.length > 0 ? <p role="status">Looking up song details ({ordered.length - pending.length}/{ordered.length})...</p>
          : unavailable && <p role="status">Some song details are unavailable. You can still search by track ID.</p>)}
        <div className="stored-data-toolbar stored-data-selection">
          <button type="button" className="pill outline" disabled={!!busy || !sorted.length}
            onClick={() => selectAll(true)}>Select all</button>
          {!!chosen.length && <button type="button" className="pill outline" disabled={!!busy}
            onClick={() => selectAll(false)}>Clear selection</button>}
          <span className="stored-data-count" role="status">{chosen.length ? chosen.length + " selected" : ""}</span>
          {recordingExportEnabled() && <>
            {selected.id === "audio" && <Dropdown className="settings-select" aria-label="Batch export format"
              value={format} disabled={!!busy} onChange={choice => setFormat(choice as RecordingFormat)}>
              {Object.entries(recordingFormats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Dropdown>}
            <button type="button" className="pill outline" disabled={!!busy || !sorted.length}
              onClick={() => void batch(chosen.length ? chosen : sorted, chosen.length || searching ? undefined : playlist)}>
              {chosen.length ? "Export selected" : searching ? "Export results" : playlist ? "Export full songs + playlist" : "Export all"}</button>
          </>}
          {!!chosen.length && <button type="button" className="pill outline" disabled={!!busy}
            onClick={() => setDeletion({ row: selected, items: chosen })}>Delete selected</button>}
          {busy === "export" && exporting.current && <button type="button" className="pill outline" onClick={() => exporting.current?.abort()}>Cancel export</button>}
        </div>
        {!!sorted.length && <ul>{sorted.slice(0, limit).map((entry, index) => <StoredDataItem key={entry.key} host={host}
          checked={checked.has(entry.key)} check={event => selectRow(index, event)}
          cache={selected} entry={entry} busy={!!busy} exportBusy={singleBusy || (!!busy && busy !== "export")} format={format} reduceMotion={reduceMotion} changeFormat={setFormat}
          remove={title => setDeletion({ row: selected, items: [entry], title })} runExport={(job) => void runExport(job, true)} play={play} />)}</ul>}
        {!sorted.length && (!searching || !pending.length) && <p role="status">{searching ? "No matching songs." : "No saved recordings in this playlist."}</p>}
        {sorted.length > limit && <div ref={sentinel} role="status">Loading more...</div>}
      </> : entries === null ? <FeedbackNotice tone="error">Couldn’t list saved items.</FeedbackNotice>
        : <p role="status">{entries === undefined ? "Loading saved items…" : "No saved items."}</p>}
    </section>}
    <dialog ref={confirm} className="dialog load-ttml settings-reset-dialog" onClose={() => setDeletion(undefined)}
      aria-labelledby={confirmTitle} aria-describedby={confirmDescription}
      onCancel={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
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
