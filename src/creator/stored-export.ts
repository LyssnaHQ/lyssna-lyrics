import { exportProgress, type ExportTrack } from "./export-progress";
import ExportWorker from "./stored-export-worker?worker&inline";
import type { ExportRequest } from "./stored-export-worker";
import type { Host, TtmlTrack } from "../host";
import { localSongTags, spotifySongKey } from "../spotify-song";
import { readStoredMotionArtwork } from "../motion-artwork-storage";
import { couldBeComplete, type RecordingCoverage, type SavedRecording } from "./captured-replay";
import { downloadStoredFile, encodeRecording, recordingExportEnabled, type RecordingFormat } from "./recording-export";
import { readRecordingMetadata } from "./recording-metadata";
import { within } from "./current-lyrics";

export type PlaylistSong = {
  uri: string; uid?: string; title: string; artists: string; album?: string; duration?: number;
  addedAt: string | number | null; addedBy?: string; position: number;
};
export type RecordedPlaylist = { uri: string; name: string; tracks: PlaylistSong[] };
type Item = { key: string; savedAt?: number; duration?: number; coverage?: RecordingCoverage; track?: Partial<ExportTrack> };

function clean(text: string) {
  return text.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 100);
}

// Requests are sequential so a large playlist never queues multiple decoded songs.
class WorkerFailure extends Error {}
async function request<T>(worker: Worker, data: ExportRequest, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  let abort: (() => void) | undefined;
  try {
    return await new Promise<T>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener("abort", abort, { once: true });
      worker.onerror = () => reject(new WorkerFailure("Export worker stopped."));
      worker.onmessageerror = () => reject(new WorkerFailure("Could not read the export result."));
      worker.onmessage = event => event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.value);
      worker.postMessage(data);
    });
  } finally {
    if (abort) signal?.removeEventListener("abort", abort);
    worker.onerror = worker.onmessageerror = worker.onmessage = null;
  }
}

export async function readExportAudio(key: string, duration?: number) {
  const worker = new ExportWorker();
  try { return await request<SavedRecording | undefined>(worker, { action: "read", key, duration }); }
  finally { worker.terminate(); }
}

async function prepare(host: Host, item: Item, format: RecordingFormat | "cover", worker: () => Worker,
  { song, fullOnly = !!song, signal, onSong }: {
    song?: PlaylistSong; fullOnly?: boolean; signal?: AbortSignal; onSong?: (track: TtmlTrack) => void;
  }) {
  if (format === "cover") {
    const blob = await readStoredMotionArtwork(item.key, { touch: false });
    if (!blob) return;
    return { blob, name: clean(item.track?.title || item.key) + (item.key.endsWith(":webm") ? ".webm" : ".mp4") };
  }
  const id = spotifySongKey(item.key);
  if (!id) return;
  const local = localSongTags(id);
  const knownDuration = song?.duration || item.duration || local?.duration;
  const track = !local && (!knownDuration || !song) ? await within(host.lookupTrack(id), 4000) : undefined;
  if (track) onSong?.(track);
  const duration = knownDuration || track?.duration_ms;
  if (fullOnly && !duration) return;
  if (fullOnly && duration && item.coverage && !couldBeComplete(item.coverage.frames, duration, item.coverage.sampleRate)) return;
  const audio = await request<SavedRecording | undefined>(worker(), { action: "read", key: item.key, duration }, signal);
  if (!audio || (fullOnly && !audio.full)) return;
  signal?.throwIfAborted();
  const metadata = await readRecordingMetadata(host, {
    id, title: song?.title || track?.name || local?.title || id,
    artists: song?.artists || track?.artists.map(a => a.name).join(", ") || local?.artist || "",
    album: song?.album || track?.album?.name || local?.album, albumUri: track?.album?.uri,
    cover: track?.album?.images?.[0]?.url ?? "",
  }, undefined, track, onSong);
  signal?.throwIfAborted();
  const name = ["TITLE", "ARTIST"].map(tag => metadata.tags.find(t => t.name === tag)?.value).filter(Boolean).join(" - ");
  return { blob: await encodeRecording(audio.blob, format, metadata),
    name: clean(name || id) + (audio.full ? "" : " [partial]") + "." + format };
}

let exporting = false;

export async function exportCompleteTrack(host: Host, key: string, duration: number | undefined, format: RecordingFormat) {
  if (!recordingExportEnabled()) return;
  if (exporting) throw new Error("Another export is in progress.");
  const worker = new ExportWorker();
  exporting = true;
  try {
    const file = await prepare(host, { key, duration }, format, () => worker, { fullOnly: true });
    if (!file) throw new Error("No complete recording available.");
    if (recordingExportEnabled()) downloadStoredFile(file.blob, file.name.slice(0, -format.length - 1), format);
  } finally {
    worker.terminate();
    exporting = false;
  }
}

// One encoder at a time. The ZIP stores already encoded files without recompressing them.
export async function exportStored(host: Host, items: Item[], format: RecordingFormat | "cover",
  controller: AbortController, playlist?: RecordedPlaylist) {
  if (!recordingExportEnabled()) throw new Error("Export disabled.");
  const { signal } = controller;
  if (exporting) throw new Error("Another export is in progress.");
  const progress = exportProgress(host, controller);
  exporting = true;
  let instance: Worker | undefined;
  const worker = () => instance ??= new ExportWorker();
  const add = (path: string, blob: Blob, savedAt?: number) => request<void>(worker(), { action: "add", path, blob, savedAt }, signal);
  try {
    const songs = new Map<string, PlaylistSong>();
    for (const song of playlist?.tracks ?? []) if (!songs.has(song.uri)) songs.set(song.uri, song);
    const paths = new Map<string, string>();
    let failed = 0;
    for (const [index, item] of items.entries()) {
      signal?.throwIfAborted();
      if (!recordingExportEnabled()) throw new Error("Export disabled.");
      const song = songs.get(item.key);
      if (playlist && !song) continue;
      const local = localSongTags(spotifySongKey(item.key) ?? "");
      const preview = {
        title: song?.title || item.track?.title || local?.title || "Loading track...",
        artists: song?.artists || item.track?.artists || local?.artist,
        cover: item.track?.cover,
      };
      progress.update(preview, index, items.length);
      // Reuse the export's lookup. Only the open popover loads a thumbnail.
      const onSong = (track: TtmlTrack) => {
        if (!signal.aborted) progress.update({
          title: track.name || preview.title,
          artists: track.artists.map(a => a.name).join(", ") || preview.artists,
          cover: track.album?.images?.at(-1)?.url || preview.cover,
        }, index, items.length);
      };
      const file = await prepare(host, item, format, worker, { onSong, signal, song }).catch(error => {
        if (error instanceof WorkerFailure) throw error;
        failed++;
        return undefined;
      });
      signal?.throwIfAborted();
      if (!file) continue;
      const path = String(song?.position ?? index + 1).padStart(4, "0") + " - " + file.name;
      await add(path, file.blob, item.savedAt);
      paths.set(item.key, path);
    }
    if (!paths.size) throw new Error(failed ? "Could not export the selected files." : "No complete recordings available.");
    if (playlist) {
      const tracks = playlist.tracks.map(song => ({ ...song, file: paths.get(song.uri) ?? null }));
      const lines = ["#EXTM3U"];
      for (const song of tracks) {
        if (!song.file) continue;
        const label = [song.artists, song.title].filter(Boolean).join(" - ").replace(/[\r\n]/g, " ");
        lines.push("#EXTINF:" + (song.duration ? Math.round(song.duration / 1000) : -1) + "," + label, song.file);
      }
      await add("playlist.m3u8", new Blob([lines.join("\n") + "\n"]));
      await add("playlist.json", new Blob([JSON.stringify({ ...playlist, order: "custom", tracks }, null, 2)]));
    }
    progress.update(null, items.length, items.length);
    const archive = await request<Blob>(worker(), { action: "finish" }, signal);
    signal?.throwIfAborted();
    downloadStoredFile(archive, playlist?.name || (format === "cover" ? "Animated covers" : "Saved audio"), "zip");
    return { count: paths.size, skipped: items.length - paths.size, failed };
  } finally { exporting = false; instance?.terminate(); progress.close(); }
}
