import { memo, useEffect, useRef, useState } from "react";
import { Download, ImageDown, Music2, Play, Trash2 } from "lucide-react";
import { dateAndTime } from "../local-date";
import { cancelEvent } from "../listen";
import { Dropdown } from "../dropdown";
import { ignoreFailure } from "../ignore-failure";
import type { Host } from "../host";
import { artistLabel, catalogueId, localSongTags, spotifySongKey } from "../spotify-song";
import { readStoredMotionArtwork } from "../motion-artwork-storage";
import { downloadStoredFile } from "../download";
import { recordingExportEnabled, recordingFormatOptions, type RecordingFormat } from "./recording-export";
import { exportSpectrogram } from "./spectrogram-export";
import { within } from "./current-lyrics";
import { timestamp, type Entry } from "./use-stored-list";
import { previousPercent, recordingLabel, recordingPercent } from "./captured-replay";
import { exportSingle } from "./stored-export";

let megabyteFormat: Intl.NumberFormat | undefined;
export function formatBytes(bytes: number | null | undefined) {
  if (bytes === undefined) return "Calculating…";
  if (bytes === null) return "Size unavailable";
  megabyteFormat ??= new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const megabytes = bytes / 1_000_000;
  if (megabytes > 0 && megabytes < 0.1) return `<${megabyteFormat.format(0.1)} MB`;
  return `${megabyteFormat.format(megabytes)} MB`;
}

// Thumbnails share the viewport and threshold. Drop the observer along
// with the last thumbnail, including when switching back to saved audio.
const thumbnails = new Map<Element, (visible: boolean) => void>();
let visibility: IntersectionObserver | undefined;

function updateThumbnails(entries: IntersectionObserverEntry[]) {
  for (const { target, isIntersecting } of entries) thumbnails.get(target)?.(isIntersecting);
}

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
    const observer = visibility ??= new IntersectionObserver(updateThumbnails);
    thumbnails.set(element, setVisible);
    observer.observe(element);
    return () => {
      thumbnails.delete(element);
      observer.unobserve(element);
      if (!thumbnails.size) visibility = undefined;
    };
  }, []);
  useEffect(() => {
    if (!visible) { setReady(false); setSource(undefined); return; }
    let active = true;
    let url: string | undefined;
    void readStoredMotionArtwork(entryKey, { touch: false }).then((blob) => {
      if (active && blob) setSource(url = URL.createObjectURL(blob));
    }).catch(ignoreFailure);
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [entryKey, visible]);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (visible && !reduceMotion) void element.play().catch(ignoreFailure);
    else element.pause();
  }, [visible, reduceMotion, source]);
  return <span ref={frame} className="stored-data-motion" data-ready={ready || undefined}>
    {source && <video ref={video} src={source} muted loop playsInline preload="auto"
      onLoadedData={() => setReady(true)} onError={() => setReady(false)} />}
  </span>;
}

export type SelectionModifiers = { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean };

export const StoredDataItem = memo(function StoredDataItem({
  host, audio, entry, index, busy, exportBusy, canExport, format, reduceMotion, fallbackCover,
  changeFormat, remove, runExport, play, checked, check,
}: {
  host: Host; audio: boolean; entry: Entry; busy: boolean; exportBusy: boolean; format: RecordingFormat; reduceMotion: boolean;
  index: number; canExport: boolean; fallbackCover?: string;
  checked: boolean; check(index: number, event: SelectionModifiers): void;
  changeFormat(format: RecordingFormat): void;
  remove(entry: Entry, title: string): void;
  runExport(job: () => Promise<void>, single: boolean): void;
  play(uri: string): void;
}) {
  const [details, setDetails] = useState<{ title: string; artists?: string; cover?: string;
    album?: string; playUri?: string }>();
  const [failedCover, setFailedCover] = useState<string>();
  const parts = audio ? undefined : entry.key.split(":", 2);
  const albumUri = parts && catalogueId.test(parts[0]) ? `spotify:album:${parts[0]}` : undefined;
  const trackId = spotifySongKey(entry.key);
  const local = localSongTags(entry.key);
  useEffect(() => {
    if (!albumUri || entry.track) return;
    let active = true;
    void within(host.lookupAlbumPreview(albumUri), 5000).then((album) => {
      if (active && album) setDetails({ title: album.track?.name ?? album.title, album: album.title,
        artists: album.artists ? artistLabel(album.artists) : undefined, cover: album.cover, playUri: album.track?.uri });
    });
    return () => { active = false; };
  }, [host, albumUri, entry.track]);
  const title = entry.track?.title || details?.title || local?.title || (audio ? `Track ${trackId ?? entry.key}` : "Unknown album");
  const album = entry.track?.album || details?.album;
  const artists = [entry.track?.artists || details?.artists || local?.artist, album && album !== title ? album : undefined]
    .filter(Boolean).join(" · ");
  const cover = entry.track?.cover || details?.cover || fallbackCover;
  const playUri = trackId ? entry.key : entry.track?.uri || details?.playUri || albumUri;
  const playLabel = playUri === albumUri ? `Play album ${album ?? title} on Spotify` : `Play ${title} on Spotify`;
  const duration = entry.duration || local?.duration || 0;
  const percent = entry.coverage?.sealed ? 100 : recordingPercent(entry.coverage, duration, false);
  const fileDetails = [parts?.[1]?.toUpperCase(), percent && recordingLabel(percent, previousPercent(entry.coverage, duration)),
    entry.bytes !== undefined ? formatBytes(entry.bytes) : undefined].filter(Boolean).join(" · ");
  const filename = () => [title === "Unknown album" ? entry.key.split(":", 1)[0] : title, artists].filter(Boolean).join(" - ");
  async function exportSpectrum() {
    const image = await exportSpectrogram(entry.key);
    downloadStoredFile(image, `${filename()} - Spectrogram`, "png");
  }
  async function exportItem() {
    if (!recordingExportEnabled()) return;
    await exportSingle(host, {
      key: entry.key, duration: local?.duration ?? entry.duration,
      track: { title: audio ? title : filename(), artists: entry.track?.artists || details?.artists || local?.artist, cover },
    }, audio ? format : "cover", "saved");
  }
  return <li className="stored-data-item" data-checked={checked || undefined}
    onClick={event => {
      if (busy || (event.target as Element).closest("button, .stored-data-actions")) return;
      check(index, event);
    }}>
    <span className="load-ttml-art stored-data-art">
      <span className="stored-data-poster" aria-hidden="true">
        {cover && failedCover !== cover ? <img src={cover} alt="" loading="lazy" decoding="async" onError={() => setFailedCover(cover)} />
          : <Music2 size={18} />}
        {!audio && <StoredMotionThumbnail entryKey={entry.key} reduceMotion={reduceMotion} />}
      </span>
      {playUri && <button type="button" className="stored-data-play" disabled={busy} aria-label={playLabel}
        title={playLabel} onClick={() => play(playUri)}><Play size={17} fill="currentColor" aria-hidden="true" /></button>}
    </span>
    <div className="stored-data-track" role="button" tabIndex={busy ? -1 : 0}
      aria-pressed={checked} aria-disabled={busy} aria-label={`Select ${title}`}
      onKeyDown={event => {
        if (busy || (event.key !== " " && event.key !== "Enter")) return;
        cancelEvent(event);
        if (!event.repeat) check(index, event);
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
        {audio ? "Recorded" : "Last used"} {dateAndTime(timestamp(entry))}
      </small>}
    </div>
    <div className="load-ttml-row-actions stored-data-actions">
      {canExport && <>
        {audio && <Dropdown className="settings-select" aria-label={`Export format for ${title}`} value={format} disabled={exportBusy}
          onChange={choice => changeFormat(choice as RecordingFormat)} options={recordingFormatOptions} />}
        <button type="button" disabled={exportBusy} title={audio ? "Export audio" : "Export cover"}
          aria-label={`Export ${title}`} onClick={() => runExport(exportItem, true)}><Download size={15} aria-hidden="true" /></button>
        {audio && <button type="button" disabled={busy || exportBusy} title="Export spectrogram"
          aria-label={`Export spectrogram for ${title}`} onClick={() => runExport(exportSpectrum, true)}><ImageDown size={15} aria-hidden="true" /></button>}
      </>}
      <button type="button" className="stored-data-delete" disabled={busy} title="Delete" aria-label={`Delete ${title}`}
        onClick={() => remove(entry, title)}><Trash2 size={15} aria-hidden="true" /></button>
    </div>
  </li>;
});
