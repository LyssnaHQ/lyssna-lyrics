import { ignoreFailure } from "../../ignore-failure";
import { stopPropagation } from "../../listen";
import type { Host } from "../../host";
import { noticeSurface } from "../../notice-surface";
import { isSongUri } from "../../spotify-song";
import { recordingKey } from "../../creator/recording-identity";
import { couldBeComplete, isRecordingComplete, recordedTracksByKey, savedAudioCleared, savedAudioUpdated,
  type RecordingUpdate } from "../../creator/captured-replay";
import { recordingExportEnabled, recordingFormatOptions } from "../../creator/recording-export";
import { exportSingle } from "../../creator/stored-export";
import { createContextMenuItem, createContextMenuSubMenu } from "./contextMenu";

const downloadIcon = '<path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M8 1v9m-4-4 4 4 4-4M2 10v4h12v-4"/>';

const trashIcon = '<path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M2 4h12M6 4V1.5h4V4M3.5 4l1 10.5h7L12.5 4M6.5 7v4.5M9.5 7v4.5"/>';

function confirmDeletion(title: string | undefined, remove: () => void) {
  const { mount, container } = noticeSurface();
  mount.toggleAttribute("data-liquid-glass", document.documentElement.hasAttribute("data-lyssna-liquid-glass"));
  const dialog = document.createElement("dialog");
  dialog.className = "release-dialog";
  dialog.setAttribute("aria-labelledby", "delete-recording-title");
  dialog.setAttribute("aria-describedby", "delete-recording-description");
  dialog.innerHTML = `
    <header><h2 id="delete-recording-title">Delete saved audio?</h2></header>
    <section class="release-content"><p id="delete-recording-description"></p></section>
    <form method="dialog" class="release-actions"><div class="release-actions-main">
      <button class="release-quiet" value="cancel" autofocus>Cancel</button>
      <button class="release-primary" value="delete">Delete saved audio</button>
    </div></form>`;
  dialog.querySelector("p")!.textContent =
    `This permanently deletes saved audio for ${title ? `"${title}"` : "this song"} from this device, including audio shared by other releases with the same ISRC.`;
  dialog.onkeydown = stopPropagation;
  dialog.onclose = () => {
    mount.remove();
    if (dialog.returnValue === "delete") remove();
  };
  container.append(dialog);
  (document.fullscreenElement ?? document.body).append(mount);
  dialog.showModal();
}

export function startRecordingExportMenu(host: Host, removeRecording: (uri: string) => Promise<void>) {
  if (!recordingExportEnabled()) return;
  // Spotify builds menus synchronously. Partial recordings can also be deleted.
  const saved = new Map<string, string | undefined>();
  const complete = new Map<string, number | undefined>();
  const visible = (uris: string[]) => uris.length === 1 && complete.has(recordingKey(uris[0])) && recordingExportEnabled();
  const formats = recordingFormatOptions.map(([format, label]) =>
    createContextMenuItem(label, uris => {
      if (!visible(uris)) return;
      const uri = uris[0];
      void exportSingle(host, { key: uri, duration: complete.get(recordingKey(uri)) }, format, "complete").catch(error =>
        host.notifyError(error instanceof Error ? error.message : "Could not export recording."));
    }, visible));
  createContextMenuSubMenu("Export audio", formats, visible, downloadIcon).register();
  const canDelete = (uris: string[]) => uris.length === 1 && saved.has(recordingKey(uris[0])) && recordingExportEnabled();
  createContextMenuItem("Delete saved audio", uris => {
    if (!canDelete(uris)) return;
    const uri = recordingKey(uris[0]);
    confirmDeletion(saved.get(uri), () => {
      if (saved.has(uri) && recordingExportEnabled())
        void removeRecording(uri).catch(() => host.notifyError("Could not delete saved audio."));
    });
  }, canDelete, trashIcon).register();

  let deleted: Set<string> | undefined = new Set();
  let cleared = false;
  async function load() {
    const tracks = await recordedTracksByKey();
    if (cleared) return;
    const pending = [];
    for (const item of tracks.values()) {
      const { key, duration, coverage } = item;
      if (!isSongUri(key)) continue;
      if (!deleted?.has(key)) {
        saved.set(key, item.track?.title);
        if (coverage.sealed) complete.set(key, duration);
      }
      if (!coverage.sealed && duration && couldBeComplete(coverage.frames, duration, coverage.sampleRate))
        pending.push(item);
    }
    // Keep newest-first verification without sorting the entire library.
    pending.sort((a, b) => b.savedAt - a.savedAt);
    for (const { key, duration } of pending) {
      if (cleared) return;
      if (await isRecordingComplete(key, duration!).catch(() => false) && !cleared && !deleted?.has(key)) complete.set(key, duration);
    }
  }
  window.addEventListener(savedAudioUpdated, event => {
    const { uri, sealed, duration } = (event as CustomEvent<RecordingUpdate>).detail;
    if (!isSongUri(uri)) return;
    if (!saved.has(uri)) saved.set(uri, undefined);
    if (sealed) complete.set(uri, duration);
    else complete.delete(uri);
  });
  window.addEventListener(savedAudioCleared, event => {
    if (event instanceof CustomEvent && event.detail) {
      saved.delete(event.detail);
      complete.delete(event.detail);
      deleted?.add(event.detail);
    } else {
      cleared = true;
      saved.clear();
      complete.clear();
    }
  });
  void load().catch(ignoreFailure).finally(() => { deleted = undefined; });
}
