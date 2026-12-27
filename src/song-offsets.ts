import { isNumber } from "./value-types";
import { catalogueId, isSongUri, spotifySongKey, spotifySongUri } from "./spotify-song";

type Format = "cloud" | "backup";
type SongOffsets = Record<string, number>;

export function canSyncOffset(uri: string) {
  return uri.length <= 512 && isSongUri(uri);
}

export function exportSongOffsets(offsets: SongOffsets, format: Format) {
  const result: SongOffsets = {};
  for (const id of Object.keys(offsets)) {
    const uri = spotifySongUri(id);
    if (format === "backup" || canSyncOffset(uri)) result[uri] = offsets[id];
  }
  return result;
}

// Backups may contain bare IDs and untrusted offsets. Cloud settings
// use full URIs and the server's numeric range.
export function importSongOffsets(offsets: Record<string, unknown>, format: Format) {
  const result: SongOffsets = {};
  for (const uri of Object.keys(offsets)) {
    const value = offsets[uri];
    if (!isNumber(value)) continue;
    if (format === "backup" && (!Number.isFinite(value) || Math.abs(value) > 10_000)) continue;
    const id = format === "backup" && catalogueId.test(uri) ? uri : spotifySongKey(uri);
    if (id) result[id] = value;
  }
  return result;
}
