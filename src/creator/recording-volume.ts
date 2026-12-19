import shareAudioDiagram from "../../assets/share-spotify-audio.webp?inline";
import { lyssnaLogo } from "../host";
import { noticeSurface } from "../notice-surface";

export const recordingVolume = 0.5;

export function confirmRecordingVolume(view: Window, desktop: boolean, canRemember: boolean, output: string | undefined,
  finish: (confirmed: boolean, remember: boolean) => void) {
  const document = view.document;
  const windowsMixer = desktop && /^win/i.test(view.navigator.platform);
  const { mount, container } = noticeSurface(document);
  mount.toggleAttribute("data-liquid-glass", document.documentElement.hasAttribute("data-lyssna-liquid-glass"));
  const dialog = document.createElement("dialog");
  dialog.className = "release-dialog";
  dialog.setAttribute("aria-labelledby", "lyssna-recording-volume-title");
  dialog.setAttribute("aria-describedby", "lyssna-recording-volume-description lyssna-recording-share-steps");
  dialog.innerHTML = `
    <header style="--release-step: 0">
      <p class="release-brand release-recording-brand">${lyssnaLogo}Lyssna Lyrics</p>
      <h2 id="lyssna-recording-volume-title">Share Spotify audio</h2>
    </header>
    <div id="lyssna-recording-volume-description">
      <div class="release-content" style="--release-step: 1">
        ${output ? '<p>Spotify will play at <strong>100% volume</strong> through <strong data-device></strong> while recording. This can be very loud. Your previous volume and output return afterward.</p>' :
          `<p>Recording locks Spotify's volume at <strong>50%</strong> and can make playback louder. Your previous volume returns when the track is fully recorded or recording stops.</p>`}
      </div>
      ${windowsMixer && !output ? '<div class="release-content release-recording-mixer"><p>For consistent capture, set Spotify to <strong>100%</strong> in Windows Volume Mixer.</p></div>' : ""}
    </div>
    <section class="release-content release-recording-guide" style="--release-step: 2" aria-labelledby="lyssna-recording-share-title">
      <h3 id="lyssna-recording-share-title">How to share</h3>
      <ol id="lyssna-recording-share-steps">
        ${desktop ? `
          <li>Open <strong>Window</strong> and select <strong>Spotify</strong>.</li>
          <li>Turn on <strong>Also share app audio</strong>, then click <strong>Share with Audio</strong>.</li>` : `
          <li>Select the current Spotify tab in the picker.</li>
          <li>Turn on tab audio, then click <strong>Share</strong>.</li>`}
      </ol>
      ${desktop ? `<img src="${shareAudioDiagram}" alt="Spotify window picker with the window, app audio toggle, and Share with Audio button highlighted." />` : ""}
      <p class="release-small">Play from the beginning to record the whole song. Use <strong>Stop sharing</strong> when you're done.</p>
    </section>
    <footer class="release-actions" style="--release-step: 3">
      ${canRemember ? `<label class="release-recording-preference">
        <input type="checkbox" data-remember />
        Don't show this again
      </label>` : ""}
      <div class="release-actions-main">
        <button type="button" class="release-quiet" data-cancel autofocus>Cancel</button>
        <button type="button" class="release-primary" data-continue>Continue</button>
      </div>
    </footer>`;
  if (output) dialog.querySelector<HTMLElement>("[data-device]")!.textContent = output;
  const close = (confirmed = false) => {
    if (!dialog.isConnected) return;
    const remember = confirmed && dialog.querySelector<HTMLInputElement>("[data-remember]")?.checked === true;
    view.removeEventListener("pagehide", cancel);
    dialog.close();
    mount.remove();
    finish(confirmed, remember);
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
