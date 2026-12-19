import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js/lib/zip-core-native.js";
import type { Host } from "../host";
import { localSongTags, spotifySongKey } from "../spotify-song";
import { readStoredMotionArtwork } from "../motion-artwork-storage";
import { couldBeComplete, readStoredRecording, type RecordingCoverage } from "./captured-replay";
import { downloadStoredFile, encodeRecording, recordingExportEnabled, type RecordingFormat } from "./recording-export";
import { readRecordingMetadata } from "./recording-metadata";
import { within } from "./current-lyrics";

export type PlaylistSong = {
  uri: string; uid?: string; title: string; artists: string; album?: string; duration?: number;
  addedAt: string | number | null; addedBy?: string; position: number;
};
export type RecordedPlaylist = { uri: string; name: string; tracks: PlaylistSong[] };
type Item = { key: string; savedAt?: number; duration?: number; coverage?: RecordingCoverage; track?: { title?: string } };

function clean(text: string) {
  return text.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 100);
}

async function prepare(host: Host, item: Item, format: RecordingFormat | "cover", song?: PlaylistSong) {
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
  const duration = knownDuration || track?.duration_ms;
  if (song && !duration) return;
  if (song && duration && item.coverage && !couldBeComplete(item.coverage.frames, duration, item.coverage.sampleRate)) return;
  const audio = await readStoredRecording(item.key, duration);
  if (!audio || (song && !audio.full)) return;
  const metadata = await readRecordingMetadata(host, {
    id, title: song?.title || track?.name || local?.title || id,
    artists: song?.artists || track?.artists.map(a => a.name).join(", ") || local?.artist || "",
    album: song?.album || track?.album?.name || local?.album, albumUri: track?.album?.uri,
    cover: track?.album?.images?.[0]?.url ?? "",
  }, undefined, track);
  const name = ["TITLE", "ARTIST"].map(tag => metadata.tags.find(t => t.name === tag)?.value).filter(Boolean).join(" - ");
  return { blob: await encodeRecording(audio.blob, format, metadata),
    name: clean(name || id) + (audio.full ? "" : " [partial]") + "." + format };
}

// One encoder at a time. The ZIP stores already encoded files without recompressing them.
export async function exportStored(host: Host, items: Item[], format: RecordingFormat | "cover",
  progress: (text: string) => void, playlist?: RecordedPlaylist, signal?: AbortSignal) {
  if (!recordingExportEnabled()) throw new Error("Export disabled.");
  const writer = new BlobWriter("application/zip");
  const zip = new ZipWriter(writer, { level: 0, useWebWorkers: false, zip64: true });
  try {
    const songs = new Map<string, PlaylistSong>();
    for (const song of playlist?.tracks ?? []) if (!songs.has(song.uri)) songs.set(song.uri, song);
    const paths = new Map<string, string>();
    let failed = 0;
    for (const [index, item] of items.entries()) {
      signal?.throwIfAborted();
      if (!recordingExportEnabled()) throw new Error("Export disabled.");
      progress("Exporting " + (index + 1) + " of " + items.length);
      const song = songs.get(item.key);
      if (playlist && !song) continue;
      const file = await prepare(host, item, format, song).catch(() => { failed++; return undefined; });
      if (!file) continue;
      signal?.throwIfAborted();
      const path = String(song?.position ?? index + 1).padStart(4, "0") + " - " + file.name;
      await zip.add(path, new BlobReader(file.blob), { lastModDate: item.savedAt ? new Date(item.savedAt) : undefined, signal });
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
      await zip.add("playlist.m3u8", new BlobReader(new Blob([lines.join("\n") + "\n"])));
      await zip.add("playlist.json", new BlobReader(new Blob([JSON.stringify({ ...playlist, order: "custom", tracks }, null, 2)])));
    }
    const archive = await zip.close();
    signal?.throwIfAborted();
    downloadStoredFile(archive, playlist?.name || (format === "cover" ? "Animated covers" : "Saved audio"), "zip");
    return { count: paths.size, skipped: items.length - paths.size, failed };
  } catch (error) {
    await writer.writable.abort(error).catch(() => {});
    throw error;
  }
}
