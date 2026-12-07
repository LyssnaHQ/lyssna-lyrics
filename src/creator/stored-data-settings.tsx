import { useEffect, useId, useRef, useState } from "react";
import { Download, ImageDown, Music2, Trash2 } from "lucide-react";
import { SettingRow } from "../lyssna/setting-row";
import type { Host, TtmlTrack } from "../host";
import { localSongTags, spotifySongKey } from "../spotify-song";
import { clearMotionArtworkCache, removeMotionArtworkCache } from "../motion-artwork";
import { cachedMotionArtworkBytes, listStoredMotionArtwork, motionArtworkBudget, readStoredMotionArtwork } from "../motion-artwork-storage";
import { stopCreatorCaptures } from "./capture-sessions";
import { clearRecordedAudio, clearV1RecordedAudio, listRecordedTracks, readStoredRecording, savedAudioBytes, type RecordingVersion } from "./captured-replay";
import { downloadRecording, downloadStoredFile, recordingExportEnabled, recordingFormats, type RecordingFormat } from "./recording-export";
import { readRecordingMetadata } from "./recording-metadata";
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
type Entry = { key: string; bytes?: number; version?: RecordingVersion };
const pageSize = 10;

function StoredDataItem({ host, cache, entry, busy, format, changeFormat, remove, runExport }: {
  host: Host; cache: Cache; entry: Entry; busy: boolean; format: RecordingFormat;
  changeFormat(format: RecordingFormat): void; remove(): void; runExport(job: () => Promise<void>): void;
}) {
  const [details, setDetails] = useState<{ title: string; artists?: string; cover?: string; track?: TtmlTrack }>();
  const [failedCover, setFailedCover] = useState<string>();
  const [albumId, extension] = entry.key.split(":");
  const trackId = spotifySongKey(entry.key);
  const local = localSongTags(entry.key);
  useEffect(() => {
    let active = true;
    if (cache.id === "cover") {
      void within(host.lookupAlbum(`spotify:album:${albumId}`), 4000).then((album) => {
        if (active && album) setDetails({ title: album.name ?? "", artists: album.artists?.map(({ name }) => name).join(", "),
          cover: album.images?.findLast(({ url }) => url)?.url });
      });
    } else if (trackId && !localSongTags(trackId)) {
      void within(host.lookupTrack(trackId), 4000).then((track) => {
        if (active && track) setDetails({ title: track.name, artists: track.artists.map(({ name }) => name).join(", "),
          cover: track.album?.images?.findLast(({ url }) => url)?.url, track });
      });
    }
    return () => { active = false; };
  }, [host, cache.id, trackId, albumId]);
  const title = details?.title || local?.title || (cache.id === "cover" ? `Album ${albumId}` : `Track ${trackId ?? entry.key}`);
  const artists = details?.artists || local?.artist;
  const currentTrack = cache.id === "audio" && !details?.cover ? host.track() : undefined;
  const cover = details?.cover || (currentTrack?.id === trackId ? currentTrack?.cover : undefined);
  const fileDetails = [cache.id === "cover" ? extension?.toUpperCase() : undefined,
    entry.bytes !== undefined ? formatBytes(entry.bytes) : undefined].filter(Boolean).join(" · ");
  const filename = [title, artists].filter(Boolean).join(" - ");
  async function exportSpectrum() {
    const image = await exportSpectrogram(entry.key);
    downloadStoredFile(image, `${filename} - Spectrogram`, "png");
  }
  async function exportItem() {
    if (!recordingExportEnabled()) return;
    if (cache.id === "cover") {
      const art = await readStoredMotionArtwork(entry.key);
      if (!art) throw new Error("This cover is no longer saved.");
      downloadStoredFile(art, filename, extension === "webm" ? "webm" : "mp4");
    } else {
      const track = details?.track ?? (trackId && !local ? await within(host.lookupTrack(trackId), 4000) : undefined);
      const audio = await readStoredRecording(entry.key, track?.duration_ms ?? local?.duration);
      if (!audio) throw new Error("This audio is no longer saved.");
      const firstPartyTrack = host.track();
      const metadata = await readRecordingMetadata(host, firstPartyTrack && firstPartyTrack.id === trackId ? firstPartyTrack : {
        id: trackId ?? entry.key, title: track?.name ?? title, artists: track?.artists.map(({ name }) => name).join(", ") ?? artists ?? "",
        cover: track?.album?.images?.[0]?.url ?? "", album: track?.album?.name ?? local?.album, albumUri: track?.album?.uri,
      });
      const name = [metadata.tags.find(({ name }) => name === "TITLE")?.value, metadata.tags.find(({ name }) => name === "ARTIST")?.value]
        .filter(Boolean).join(" - ");
      await downloadRecording(audio.blob, name || filename, format, metadata);
    }
  }
  return <li className="stored-data-item">
    <span className="load-ttml-art stored-data-art" aria-hidden="true">
      {cover && failedCover !== cover ? <img src={cover} alt="" loading="lazy" decoding="async" onError={() => setFailedCover(cover)} />
        : <Music2 size={18} />}
    </span>
    <div className="stored-data-track">
      <div className="stored-data-title">
        <strong title={title}>{title}</strong>
        {entry.version && <span className="stored-data-version">v{entry.version}</span>}
      </div>
      {(artists || fileDetails) && <small className="stored-data-meta">
        {artists && <span className="stored-data-artists" title={artists}>{artists}</span>}
        {fileDetails && <span className="stored-data-file-details">{fileDetails}</span>}
      </small>}
    </div>
    <div className="load-ttml-row-actions stored-data-actions">
      {recordingExportEnabled() && <>
        {cache.id === "audio" && <select className="settings-select" aria-label={`Export format for ${title}`} value={format} disabled={busy}
          onChange={(event) => changeFormat(event.target.value as RecordingFormat)}>
          {Object.entries(recordingFormats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>}
        <button type="button" disabled={busy} title={cache.id === "audio" ? "Export audio" : "Export cover"}
          aria-label={`Export ${title}`} onClick={() => runExport(exportItem)}><Download size={15} aria-hidden="true" /></button>
        {cache.id === "audio" && <button type="button" disabled={busy} title="Export spectrogram"
          aria-label={`Export spectrogram for ${title}`} onClick={() => runExport(exportSpectrum)}><ImageDown size={15} aria-hidden="true" /></button>}
      </>}
      <button type="button" className="stored-data-delete" disabled={busy} title="Delete" aria-label={`Delete ${title}`}
        onClick={remove}><Trash2 size={15} aria-hidden="true" /></button>
    </div>
  </li>;
}

export function StoredDataSettings({ host, notice, removeRecording }: {
  host: Host; notice: ReportFeedback; removeRecording(uri: string): Promise<void>;
}) {
  const [busy, setBusy] = useState<string>();
  const [sizes, setSizes] = useState<Partial<Record<CacheId, number | null>>>({});
  const [revision, refresh] = useState(0);
  const [selected, setSelected] = useState<Cache>();
  const [entries, setEntries] = useState<Entry[] | null>();
  const [limit, setLimit] = useState(pageSize);
  const [format, setFormat] = useState<RecordingFormat>("flac");
  const confirmV1 = useRef<HTMLDialogElement>(null);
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
  const audioSize = selected?.id === "audio" ? sizes.audio : undefined;
  useEffect(() => {
    if (!selected) return;
    let active = true;
    void selected.list().then(
      (items) => { if (active) setEntries(items); },
      () => { if (active) setEntries(null); },
    );
    return () => { active = false; };
  }, [selected, revision, audioSize]);

  function manage(row: Cache) {
    setEntries(undefined);
    setLimit(pageSize);
    setSelected(selected === row ? undefined : row);
  }

  async function updateStorage(row: Cache, entry?: Entry, v1Only = false) {
    setBusy(row.id);
    notice("");
    try {
      if (entry) {
        await (row.id === "audio" ? removeRecording(entry.key) : removeMotionArtworkCache(entry.key));
      } else {
        if (row.id === "audio") await stopCreatorCaptures();
        if (v1Only) await clearV1RecordedAudio();
        else await row.clear();
      }
      notice(entry ? "Saved item deleted." : v1Only ? "v1 recordings cleared." : `${row.label} cleared.`, "success");
    } catch {
      notice(entry ? "Couldn’t delete the saved item." : v1Only ? "Couldn’t clear v1 recordings." : `Couldn’t clear ${row.label.toLowerCase()}.`, "error");
    } finally {
      refresh((value) => value + 1);
      setBusy(undefined);
    }
  }

  async function runExport(job: () => Promise<void>) {
    setBusy("export");
    notice("");
    try { await job(); }
    catch (error) { notice(error instanceof Error ? error.message : "Couldn’t export the saved item.", "error"); }
    finally { setBusy(undefined); }
  }

  return <>
    <div className="lyrics-settings-group">
    {rows.map((row) => <SettingRow key={row.id} label={row.label} help={row.help}>
      <div className="settings-actions">
        <span className="stored-data-size" aria-live="polite">{formatBytes(sizes[row.id])}</span>
        <button type="button" className="pill outline" aria-expanded={selected === row} disabled={!!busy}
          onClick={() => manage(row)}>{selected === row ? "Hide" : "Manage"}</button>
        <button type="button" className="pill outline" aria-label={`Clear ${row.label.toLowerCase()}`} disabled={!!busy}
          onClick={() => void updateStorage(row)}>{busy === row.id ? "Clearing…" : "Clear"}</button>
      </div>
    </SettingRow>)}
    </div>
    {selected && <section className="stored-data-items" aria-label={selected.label}>
      <div className="stored-data-heading">
        <h3>{selected.label}</h3>
        {selected.id === "audio" && entries?.some((entry) => entry.version === 1) &&
          <button type="button" className="pill outline" disabled={!!busy} onClick={() => confirmV1.current?.showModal()}>Clear v1 recordings</button>}
      </div>
      {entries?.length ? <>
        <ul>{entries.slice(0, limit).map((entry) => <StoredDataItem key={entry.key} host={host}
          cache={selected} entry={entry} busy={!!busy} format={format} changeFormat={setFormat}
          remove={() => void updateStorage(selected, entry)} runExport={(job) => void runExport(job)} />)}</ul>
        {entries.length > limit && <button type="button" className="pill outline"
          onClick={() => setLimit((value) => value + pageSize)}>Show more ({entries.length - limit})</button>}
      </> : entries === null ? <FeedbackNotice tone="error">Couldn’t list saved items.</FeedbackNotice>
        : <p role="status">{entries === undefined ? "Loading saved items…" : "No saved items."}</p>}
    </section>}
    <dialog ref={confirmV1} className="dialog load-ttml settings-reset-dialog"
      aria-labelledby={confirmTitle} aria-describedby={confirmDescription}
      onCancel={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <header className="load-ttml-head"><h2 id={confirmTitle}>Clear v1 recordings?</h2></header>
      <div className="load-ttml-body">
        <p id={confirmDescription}>This permanently deletes all v1 audio recordings on this device.</p>
        <div className="load-ttml-actions settings-reset-actions">
          <button type="button" autoFocus onClick={() => confirmV1.current?.close()}>Cancel</button>
          <button type="button" onClick={() => {
            confirmV1.current?.close();
            if (selected?.id === "audio") void updateStorage(selected, undefined, true);
          }}>Clear v1 recordings</button>
        </div>
      </div>
    </dialog>
  </>;
}
