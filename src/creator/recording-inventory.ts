import type { Range } from "./recording-timeline";

export const legacySampleRate = 48_000;
export const recordingSealVersion = 2;

export type RecordedSongInfo = { uri: string; title: string; artists: string; album?: string; cover?: string; duration?: number };
export type TrackRecording = { track?: RecordedSongInfo; uri: string; isrc?: string; frames: number; sampleRate?: number; bytes?: number; savedAt?: number; duration?: number;
  sealed?: boolean; sealVersion?: number; checkedGaps?: boolean; spans?: Range[]; version?: 2 | 3 | 4 };
export type RecordingVersion = 1 | 2 | 3 | 4;
export type RecordingCoverage = { legacy?: RecordingCoverage; version?: RecordingVersion; uri: string; frames: number; sampleRate: number; sealed?: boolean };

export const hasVerifiedSeal = (track: TrackRecording | undefined) => track?.sealed === true && track.sealVersion === recordingSealVersion;

// Opus and PCM can share a timeline. Both old and new timelines can
// contribute storage to the same public Spotify URI.
export const recordingUri = (uri: string) => uri.startsWith("opus:") ? uri.slice(5) : uri;
const trackUri = (uri: string) => uri.startsWith("v3:") || uri.startsWith("v4:") ? uri.slice(3) : uri;
export const publicUri = (uri: string) => trackUri(recordingUri(uri));

export function recordingVersions(records: TrackRecording[]) {
  const versions = new Map<string, RecordingVersion>();
  for (const record of records) {
    if (record.version) versions.set(recordingUri(record.uri), record.version);
  }
  return versions;
}

// Sort the few version groups. Database order breaks ties for track metadata.
function byGeneration(records: TrackRecording[]) {
  const groups = new Map<RecordingVersion, TrackRecording[]>();
  for (const record of records) {
    const version = record.version ?? 1;
    const group = groups.get(version);
    if (group) group.push(record);
    else groups.set(version, [record]);
  }
  return [...groups.values()].sort((a, b) => (a[0].version ?? 1) - (b[0].version ?? 1));
}

export function recordingInventory(records: TrackRecording[], requireGapCheck = false) {
  const tracks = new Map<string, { key: string; bytes?: number; savedAt: number; version: RecordingVersion;
    track?: RecordedSongInfo; isrc?: string; duration?: number; coverage: RecordingCoverage }>();
  const first = records[0]?.version || 1;
  const mixed = records.some(record => (record.version ?? 1) !== first);
  const versions = mixed ? recordingVersions(records) : undefined;
  const generations = mixed ? byGeneration(records) : [records];

  // Sum storage across generations, but show progress only for the newest timeline.
  for (const generation of generations) for (const record of generation) {
    if (!record.frames) continue;
    const timeline = recordingUri(record.uri);
    const key = trackUri(timeline);
    const previous = tracks.get(key);
    const version = versions ? versions.get(timeline) ?? 1 : first;
    const same = previous?.version === version ? previous : undefined;
    const legacy = version === 4 ? previous?.coverage.legacy ?? previous?.coverage : undefined;
    tracks.set(key, {
      key,
      bytes: record.bytes === undefined || (previous && previous.bytes === undefined)
        ? undefined : record.bytes + (previous?.bytes ?? 0),
      savedAt: Math.max(record.savedAt ?? 0, previous?.savedAt ?? 0),
      track: record.track ?? previous?.track,
      isrc: record.isrc ?? previous?.isrc,
      duration: record.duration || previous?.duration || record.track?.duration,
      coverage: { uri: key, version, legacy, frames: record.frames + (same?.coverage.frames ?? 0),
        sampleRate: record.sampleRate ?? legacySampleRate,
        sealed: (hasVerifiedSeal(record) && (!requireGapCheck || version !== 4 || !!record.checkedGaps)) || !!same?.coverage.sealed },
      version,
    });
  }
  return tracks;
}
