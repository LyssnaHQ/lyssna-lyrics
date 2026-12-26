import { forgetExport, pendingExports, savedFile, saveExport, saveFile } from "./export-recovery";
import { Spicetify } from "../enhancements/compat";
import { exportProgress, type ExportTrack } from "./export-progress";
import { createEmbeddedWorker } from "../inline-assets";
import exportSource from "./stored-export-worker.ts?packed-worker";
import type { ExportRequest } from "./stored-export-worker";
import type { Host, Track, TtmlTrack } from "../host";
import { localSongTags, spotifySongKey } from "../spotify-song";
import { readStoredMotionArtwork } from "../motion-artwork-storage";
import { couldBeComplete, type RecordingCoverage, type SavedRecording } from "./captured-replay";
import { downloadStoredFile } from "../download";
import { encodeRecording, recordingExportEnabled, type RecordingFormat } from "./recording-export";
import { exportSavedAudio, readRecordingMetadata } from "./recording-metadata";
import { within } from "./current-lyrics";
import { resolveRecording } from "./recording-identity";

export type PlaylistSong = {
  uri: string; uid?: string; title: string; artists: string; album?: string; duration?: number; isrc?: string;
  addedAt: string | number | null; addedBy?: string; position: number;
};
export type RecordedPlaylist = { uri: string; name: string; tracks: PlaylistSong[] };
type Item = { key: string; savedAt?: number; duration?: number; coverage?: RecordingCoverage; track?: Partial<ExportTrack> };

function clean(text: string) {
  return text.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 100);
}

// Requests are sequential so a large playlist never queues multiple decoded songs.
class WorkerFailure extends Error {}
class ExportWorker {
  private worker?: Worker;

  constructor(private signal: AbortSignal) {}

  async request<T>(data: ExportRequest): Promise<T> {
    const { signal } = this;
    signal.throwIfAborted();
    // Cover downloads and skipped recordings never need to start a worker.
    if (!this.worker) {
      try {
        this.worker = await createEmbeddedWorker(exportSource, signal);
      } catch (error) {
        signal.throwIfAborted();
        throw new WorkerFailure("Could not start the export worker.", { cause: error });
      }
    }
    const worker = this.worker;
    let abort: (() => void) | undefined;
    try {
      signal.throwIfAborted();
      return await new Promise<T>((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        worker.onerror = () => reject(new WorkerFailure("Export worker stopped."));
        worker.onmessageerror = () => reject(new WorkerFailure("Could not read the export result."));
        worker.onmessage = event => event.data.error ? reject(new Error(event.data.error)) : resolve(event.data.value);
        worker.postMessage(data);
      });
    } finally {
      if (abort) signal.removeEventListener("abort", abort);
      worker.onerror = worker.onmessageerror = worker.onmessage = null;
    }
  }

  terminate() {
    this.worker?.terminate();
  }
}

async function prepare(host: Host, item: Item, format: RecordingFormat | "cover", worker: ExportWorker,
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
  const playable = item.coverage?.legacy ?? item.coverage;
  if (fullOnly && duration && playable && !playable.sealed && !couldBeComplete(playable.frames, duration, playable.sampleRate)) return;
  const key = fullOnly ? await resolveRecording(item.key, duration) : item.key;
  const audio = await worker.request<SavedRecording | undefined>({ action: "read", key, duration });
  if (!audio || (fullOnly && !audio.full)) return;
  signal?.throwIfAborted();
  const metadata = await readRecordingMetadata(host, {
    id, title: song?.title || track?.name || local?.title || item.track?.title || id,
    artists: song?.artists || track?.artists.map(a => a.name).join(", ") || local?.artist || item.track?.artists || "",
    album: song?.album || track?.album?.name || local?.album, albumUri: track?.album?.uri,
    cover: track?.album?.images?.[0]?.url ?? item.track?.cover ?? "",
  }, undefined, track, onSong);
  signal?.throwIfAborted();
  const name = ["TITLE", "ARTIST"].map(tag => metadata.tags.find(t => t.name === tag)?.value).filter(Boolean).join(" - ");
  return { blob: await encodeRecording(audio.blob, format, metadata),
    name: clean(name || id) + (audio.full ? "" : " [partial]") + "." + format };
}

export type ExportJob = {
  id: string; account?: string; created: number; items: Item[]; format: RecordingFormat | "cover";
  playlist?: RecordedPlaylist; single?: "complete" | "saved" | { track: Track; recording: SavedRecording; writers?: string[] };
};

type Result = { count: number; skipped: number; failed: number };

function checkJob(host: Host, job: ExportJob, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!recordingExportEnabled()) throw new Error("Export disabled.");
  if (job.account && host.spotifyUsername() !== job.account) throw new Error("Spotify account changed.");
}

// Independent lanes keep a single download responsive during a long archive.
// Hold the job lock while queued too, so another Spotify window cannot resume it.
async function runJob(host: Host, job: ExportJob, controller: AbortController, resume = false): Promise<Result> {
  const { signal } = controller;
  checkJob(host, job, signal);
  let persistent = !!job.account;
  if (!resume && persistent) {
    await saveExport(job).catch(() => { persistent = false; });
  }
  if (!persistent) host.notifyError("Export recovery unavailable. Keep Spotify open until the download starts.");
  const execute = async () => {
    checkJob(host, job, signal);
    if (resume) Spicetify.showNotification?.("Resuming export: " + (job.playlist?.name || job.format.toUpperCase()));
    if (!job.single) return archive(host, job, controller, persistent, resume);
    if (typeof job.single === "object" && job.format !== "cover") {
      const { track, recording, writers } = job.single;
      await exportSavedAudio(host, track, recording, job.format, writers);
      return { count: 1, skipped: 0, failed: 0 };
    }
    const worker = new ExportWorker(signal);
    try {
      const file = await prepare(host, job.items[0], job.format, worker, { fullOnly: job.single === "complete", signal });
      checkJob(host, job, signal);
      if (!file) throw new Error("Recording unavailable.");
      const dot = file.name.lastIndexOf(".");
      downloadStoredFile(file.blob, file.name.slice(0, dot), file.name.slice(dot + 1));
      return { count: 1, skipped: 0, failed: 0 };
    } finally { worker.terminate(); }
  };
  const run = async () => {
    try {
      const lane = job.single ? "song" : "archive";
      return await (navigator.locks ? navigator.locks.request("lyssna-export-" + lane, { signal }, execute) : execute());
    } finally {
      if (persistent) await forgetExport(job.id).catch(() => host.notifyError("Could not clear export recovery data."));
    }
  };
  if (!navigator.locks) return run();
  return navigator.locks.request("lyssna-export-" + job.id, { ifAvailable: true }, async lock => {
    if (!lock) return { count: 0, skipped: 0, failed: 0 };
    return run();
  });
}

export async function recoverExports(host: Host) {
  if (!recordingExportEnabled()) return;
  const jobs = await pendingExports();
  if (!jobs.length) return;
  for (let i = 0; !host.spotifyUsername() && i < 30; i++) await new Promise(resolve => setTimeout(resolve, 1000));
  for (const job of jobs.sort((a, b) => a.created - b.created)) {
    if (Date.now() - job.created > 7 * 86400000) {
      await forgetExport(job.id);
      continue;
    }
    if (!job.account || job.account !== host.spotifyUsername()) continue;
    void runJob(host, job, new AbortController(), true).catch(error => {
      if (error?.name !== "AbortError") host.notifyError(error.message || "Could not resume export.");
    });
  }
}

export function exportSection(host: Host, track: Track, recording: SavedRecording, format: RecordingFormat, writers?: string[]) {
  return runJob(host, { id: crypto.randomUUID(), account: host.spotifyUsername(), created: Date.now(),
    items: [], format, single: { track, recording, writers } }, new AbortController());
}

export function exportSingle(host: Host, item: Item, format: ExportJob["format"], single: "complete" | "saved") {
  return runJob(host, { id: crypto.randomUUID(), account: host.spotifyUsername(), created: Date.now(),
    items: [item], format, single }, new AbortController());
}

export function exportStored(host: Host, items: Item[], format: ExportJob["format"],
  controller: AbortController, playlist?: RecordedPlaylist) {
  return runJob(host, { id: crypto.randomUUID(), account: host.spotifyUsername(), created: Date.now(),
    items, format, playlist }, controller);
}

async function archive(host: Host, job: ExportJob, controller: AbortController, persistent: boolean, resume: boolean) {
  const { items, format, playlist } = job;
  const { signal } = controller;
  const worker = new ExportWorker(signal);
  const progress = exportProgress(host, controller);
  let cache = persistent;
  const add = (path: string, blob: Blob, savedAt?: number) => worker.request<void>({ action: "add", path, blob, savedAt });
  try {
    const songs = new Map<string, PlaylistSong>();
    for (const song of playlist?.tracks ?? []) if (!songs.has(song.uri)) songs.set(song.uri, song);
    const paths = new Map<string, string>();
    let failed = 0;
    for (const [index, item] of items.entries()) {
      checkJob(host, job, signal);
      const song = songs.get(item.key);
      if (playlist && !song) continue;
      const local = localSongTags(spotifySongKey(item.key) ?? "");
      const preview = {
        title: song?.title || item.track?.title || local?.title || "Loading track...",
        artists: song?.artists || item.track?.artists || local?.artist,
        cover: item.track?.cover,
      };
      const cached = resume ? await savedFile(job.id, index).catch(() => undefined) : undefined;
      progress.update(cached ? { title: cached.name, artists: "Restoring from saved export" } : preview, index, items.length);
      // Reuse the export's lookup. Only the open popover loads a thumbnail.
      const onSong = (track: TtmlTrack) => {
        if (!signal.aborted) progress.update({
          title: track.name || preview.title,
          artists: track.artists.map(a => a.name).join(", ") || preview.artists,
          cover: track.album?.images?.at(-1)?.url || preview.cover,
        }, index, items.length);
      };
      const file = cached ?? await prepare(host, item, format, worker, { onSong, signal, song }).catch(error => {
        if (error instanceof WorkerFailure) throw error;
        failed++;
        return undefined;
      });
      signal?.throwIfAborted();
      if (!file) continue;
      if (!cached && cache) {
        await saveFile(job.id, index, file).catch(() => {
          cache = false;
          host.notifyError("Recovery storage full. Remaining files will be rebuilt if Spotify restarts.");
        });
      }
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
    const archive = await worker.request<Blob>({ action: "finish" });
    checkJob(host, job, signal);
    downloadStoredFile(archive, playlist?.name || (format === "cover" ? "Animated covers" : "Saved audio"), "zip");
    return { count: paths.size, skipped: items.length - paths.size, failed };
  } finally { worker.terminate(); progress.close(); }
}
