import { noticeSurface } from "../notice-surface";

export const recordingVolume = 0.5;

export function confirmRecordingVolume(view: Window, windowsMixer: boolean, finish: (confirmed: boolean) => void) {
  const document = view.document;
  const { mount, container } = noticeSurface(document);
  mount.toggleAttribute("data-liquid-glass", document.documentElement.hasAttribute("data-lyssna-liquid-glass"));
  const dialog = document.createElement("dialog");
  dialog.className = "release-dialog";
  dialog.setAttribute("aria-labelledby", "lyssna-recording-volume-title");
  dialog.setAttribute("aria-describedby", "lyssna-recording-volume-description");
  dialog.innerHTML = `
    <header style="--release-step: 0">
      <p class="release-brand">Lyssna Lyrics</p>
      <h2 id="lyssna-recording-volume-title">Volume while recording</h2>
    </header>
    <div id="lyssna-recording-volume-description">
      <div class="release-content" style="--release-step: 1">
        <p>Recording locks Spotify's volume at <strong>50%</strong> and can make playback louder. Your previous volume returns when the track is fully recorded or recording stops.</p>
      </div>
      ${windowsMixer ? '<div class="release-content release-recording-mixer"><p>For consistent capture, set Spotify to <strong>100%</strong> in Windows Volume Mixer.</p></div>' : ""}
    </div>
    <footer class="release-actions" style="--release-step: 2">
      <div class="release-actions-main">
        <button type="button" class="release-quiet" data-cancel autofocus>Cancel</button>
        <button type="button" class="release-primary" data-continue>Continue</button>
      </div>
    </footer>`;
  const close = (confirmed = false) => {
    if (!dialog.isConnected) return;
    view.removeEventListener("pagehide", cancel);
    dialog.close();
    mount.remove();
    finish(confirmed);
  };
  const cancel = () => close();
  view.addEventListener("pagehide", cancel, { once: true });
  dialog.addEventListener("close", cancel, { once: true });
  dialog.addEventListener("cancel", (event) => event.stopPropagation());
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.querySelector("[data-cancel]")?.addEventListener("click", cancel);
  dialog.querySelector("[data-continue]")?.addEventListener("click", () => close(true));
  container.append(dialog);
  (document.fullscreenElement ?? document.body).append(mount);
  dialog.showModal();
  return cancel;
}
