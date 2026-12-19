import type { Host } from "../../host";
import { spotifySongKey } from "../../spotify-song";
import { couldBeComplete, isRecordingComplete, listRecordedTracks, savedAudioCleared, savedAudioUpdated,
  type RecordingUpdate } from "../../creator/captured-replay";
import { recordingExportEnabled, recordingFormats, type RecordingFormat } from "../../creator/recording-export";
import { exportSingle } from "../../creator/stored-export";
import { createContextMenuItem, createContextMenuSubMenu } from "./contextMenu";

const downloadIcon = '<path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M8 1v9m-4-4 4 4 4-4M2 10v4h12v-4"/>';

export function startRecordingExportMenu(host: Host) {
  if (!recordingExportEnabled()) return;
  // Spotify builds menus synchronously. Keep only verified track IDs and durations.
  const complete = new Map<string, number | undefined>();
  const visible = (uris: string[]) => uris.length === 1 && complete.has(uris[0]) && recordingExportEnabled();
  const formats = (Object.keys(recordingFormats) as RecordingFormat[]).map(format =>
    createContextMenuItem(recordingFormats[format], uris => {
      if (!visible(uris)) return;
      const uri = uris[0];
      void exportSingle(host, { key: uri, duration: complete.get(uri) }, format, "complete").catch(error =>
        host.notifyError(error instanceof Error ? error.message : "Could not export recording."));
    }, visible));
  createContextMenuSubMenu("Export audio", formats, visible, downloadIcon).register();

  let deleted: Set<string> | undefined = new Set();
  let cleared = false;
  async function load() {
    const tracks = await listRecordedTracks();
    if (cleared) return;
    for (const { key, duration, coverage } of tracks) {
      if (coverage.sealed && !deleted?.has(key) && spotifySongKey(key)) complete.set(key, duration);
    }
    // Some older recordings predate the verified completion flag.
    for (const { key, duration, coverage } of tracks) {
      if (cleared) return;
      if (coverage.sealed || !duration || !spotifySongKey(key) ||
          !couldBeComplete(coverage.frames, duration, coverage.sampleRate)) continue;
      if (await isRecordingComplete(key, duration).catch(() => false) && !cleared && !deleted?.has(key)) complete.set(key, duration);
    }
  }
  window.addEventListener(savedAudioUpdated, event => {
    const { uri, sealed, duration } = (event as CustomEvent<RecordingUpdate>).detail;
    if (sealed && spotifySongKey(uri)) complete.set(uri, duration);
  });
  window.addEventListener(savedAudioCleared, event => {
    if (event instanceof CustomEvent && event.detail) {
      complete.delete(event.detail);
      deleted?.add(event.detail);
    } else {
      cleared = true;
      complete.clear();
    }
  });
  void load().catch(() => {}).finally(() => { deleted = undefined; });
}
