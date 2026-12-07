export const recordingVolume = 0.5;

export function confirmRecordingVolume(view: Window, windowsMixer: boolean, finish: (confirmed: boolean) => void) {
  const document = view.document;
  const dialog = document.createElement("dialog");
  dialog.className = "dialog load-ttml lyssna-recording-volume";
  dialog.setAttribute("aria-labelledby", "lyssna-recording-volume-title");
  dialog.setAttribute("aria-describedby", "lyssna-recording-volume-description");
  dialog.innerHTML = `
    <header class="load-ttml-head"><h2 id="lyssna-recording-volume-title">Volume while recording</h2></header>
    <div class="load-ttml-body">
      <div id="lyssna-recording-volume-description" class="settings-reset-copy">
        <p>Recording sets Spotify's volume to 50% and locks its volume controls. This can make playback louder. Your previous volume returns when the track is fully recorded or recording stops.</p>
        ${windowsMixer ? "<p>For consistent capture, set Spotify to 100% in Windows Volume Mixer. Lyssna cannot change that slider for you.</p>" : ""}
      </div>
      <div class="load-ttml-actions first-upload-actions">
        <button type="button" data-cancel autofocus>Cancel</button>
        <button type="button" data-continue>Continue</button>
      </div>
    </div>`;
  const close = (confirmed = false) => {
    if (!dialog.isConnected) return;
    view.removeEventListener("pagehide", cancel);
    dialog.close();
    dialog.remove();
    finish(confirmed);
  };
  const cancel = () => close();
  view.addEventListener("pagehide", cancel, { once: true });
  dialog.addEventListener("close", cancel, { once: true });
  dialog.addEventListener("cancel", (event) => event.stopPropagation());
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.querySelector("[data-cancel]")?.addEventListener("click", cancel);
  dialog.querySelector("[data-continue]")?.addEventListener("click", () => close(true));
  (document.fullscreenElement ?? document.body).append(dialog);
  dialog.showModal();
  return cancel;
}
