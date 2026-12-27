import warningMarkup from "./volume-warning-dialog.html?raw";
import { stopPropagation } from "../listen";
import { pluginAsset, pluginCdn } from "../optional-assets";
import { lyssnaLogo } from "../host";
import { noticeDialog, noticeSurface } from "../notice-surface";
import { recordingOutputs, watchRecordingOutputs } from "./recording-output";
export { recordingVolume } from "./recording-output";

function recordingGuide(document: Document, desktop: boolean, canRemember: boolean) {
  const dialog = noticeDialog(document, "lyssna-recording-volume-title", "lyssna-recording-share-steps");
  dialog.innerHTML = `
    <header style="--release-step: 0">
      <p class="release-brand release-recording-brand">${lyssnaLogo}Lyssna Lyrics</p>
      <h2 id="lyssna-recording-volume-title">Share Spotify audio</h2>
    </header>
    <section class="release-content release-recording-guide" style="--release-step: 2" aria-labelledby="lyssna-recording-share-title">
      <h3 id="lyssna-recording-share-title">How to share</h3>
      <ol id="lyssna-recording-share-steps">
        ${desktop ? `
          <li>Open <strong>Window</strong> and select <strong>Spotify</strong>.</li>
          <li>Turn on <strong>Also share app audio</strong>, then click <strong>Share with Audio</strong>.</li>` : `
          <li>Select the current Spotify tab in the picker.</li>
          <li>Turn on tab audio, then click <strong>Share</strong>.</li>`}
      </ol>
      ${desktop ? `<img width="1536" height="1024" referrerpolicy="no-referrer" alt="Spotify window picker with the window, app audio toggle, and Share with Audio button highlighted." />` : ""}
      <p class="release-small">Play from the beginning to record the whole song. Use <strong>Stop sharing</strong> when you're done.</p>
    </section>
    <footer class="release-actions" style="--release-step: 3">
      ${canRemember ? `<label class="release-recording-preference">
        <input type="checkbox" data-remember />
        Don't show this guide again
      </label>` : ""}
      <div class="release-actions-main">
        <button type="button" class="release-quiet" data-cancel autofocus>Cancel</button>
        <button type="button" class="release-primary" data-continue>Continue</button>
      </div>
    </footer>`;
  if (desktop) {
    // The written steps stay usable if both copies are unavailable.
    const image = dialog.querySelector<HTMLImageElement>(".release-recording-guide img")!;
    const path = "assets/share-spotify-audio.webp";
    image.onerror = () => {
      image.onerror = () => image.remove();
      image.src = pluginAsset(path);
    };
    image.src = pluginCdn(path);
  }
  return dialog;
}

export function confirmRecordingVolume(view: Window, desktop: boolean, canRemember: boolean, showGuide: boolean, preferred: string,
  finish: (confirmed: boolean, remember: boolean, output?: string) => void) {
  const document = view.document;
  const { mount, container } = noticeSurface(document);
  mount.toggleAttribute("data-liquid-glass", document.documentElement.hasAttribute("data-lyssna-liquid-glass"));
  const guide = showGuide ? recordingGuide(document, desktop, canRemember) : undefined;
  const warning = noticeDialog(document, "recording-full-volume", "recording-loudness");
  warning.classList.add("recording-warning");
  warning.setAttribute("role", "alertdialog");
  warning.innerHTML = warningMarkup;
  const list = warning.querySelector<HTMLElement>("[data-outputs]")!;
  const confirm = warning.querySelector<HTMLButtonElement>("[data-confirm]")!;
  const status = warning.querySelector('[role="status"]')!;
  let selected = desktop ? preferred : "";
  function renderOutputs() {
    const devices = desktop ? recordingOutputs() : [];
    const missing = !!selected && !devices.some(device => device.id === selected);
    confirm.disabled = missing;
    status.textContent = missing
      ? "Selected device unavailable. Choose an output to continue." : "";
    list.replaceChildren();
    for (const device of [{ id: "", description: "Current Spotify output", interface: "" }, ...devices]) {
      const label = document.createElement("label");
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "recording-output";
      radio.checked = selected === device.id;
      radio.onchange = () => {
        selected = device.id;
        confirm.disabled = false;
        status.textContent = "";
      };
      label.append(radio, [device.description, device.interface].filter(Boolean).join(" - "));
      list.append(label);
    }
  }
  const unwatch = desktop ? watchRecordingOutputs(renderOutputs) : undefined;
  const close = (confirmed = false) => {
    if (!mount.isConnected) return;
    const remember = confirmed && guide?.querySelector<HTMLInputElement>("[data-remember]")?.checked === true;
    view.removeEventListener("pagehide", cancel);
    unwatch?.();
    warning.close();
    guide?.close();
    mount.remove();
    finish(confirmed, remember, selected || undefined);
  };
  const cancel = () => close();
  view.addEventListener("pagehide", cancel, { once: true });
  for (const popup of guide ? [guide, warning] : [warning]) {
    container.append(popup);
    popup.addEventListener("close", cancel, { once: true });
    popup.addEventListener("cancel", stopPropagation);
    popup.addEventListener("keydown", stopPropagation);
    popup.querySelector("[data-cancel]")?.addEventListener("click", cancel);
  }
  const warn = () => {
    renderOutputs();
    warning.showModal();
  };
  guide?.querySelector("[data-continue]")?.addEventListener("click", warn);
  confirm.onclick = () => close(true);
  (document.fullscreenElement ?? document.body).append(mount);
  if (guide) guide.showModal();
  else warn();
  return cancel;
}
