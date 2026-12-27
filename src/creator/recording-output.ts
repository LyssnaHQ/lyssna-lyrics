import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { stopPropagation } from "../listen";
import { tryReadLocal, tryWriteLocal } from "../local-storage";
import type { Host } from "../host";
import { checkLocalPlayback, playbackIsLocal, watchLocalPlayback } from "../spotify-connect";
import { noticeSurface } from "../notice-surface";

export const recordingVolume = 1;

type Device = { id: string; description: string; interface?: string; present: boolean };
type Selector = {
  audioDevices(): Device[];
  selectedAudioDevice(): string | undefined;
  getSelectedAudioOutputDevice(): Promise<string | undefined>;
  setSelectedAudioOutputDevice(id: string, persist: boolean): Promise<void>;
  getEvents(): { addListener(name: string, callback: () => void): () => void };
};
type Client = { Platform?: { ExclusiveModeAPI?: Selector } };

function selector() {
  const client = globalThis as { Spicetify?: Client; SpotiKit?: Client };
  return client.Spicetify?.Platform?.ExclusiveModeAPI ?? client.SpotiKit?.Platform?.ExclusiveModeAPI;
}

export function recordingOutputs() {
  return (selector()?.audioDevices?.() ?? []).filter(device =>
    device.present && device.id && device.id !== "default" && device.description);
}

export function watchRecordingOutputs(refresh: () => void) {
  return selector()?.getEvents?.().addListener("deviceListChanged", refresh);
}

const unavailable = "Recording output unavailable. Check Recording output in Tools before sharing again.";
const outputId = (device?: string) => device && device !== "default" ? device : "";
const recoveryKey = "lyssna-lyrics.v1.recording-output";
const switchedKey = "lyssna-lyrics.v1.output-switched";
let switched = false;

function rememberSwitch() {
  switched = true;
  tryWriteLocal(switchedKey, "1");
}

export function watchOutputGuard(host: Host, view: Window, busy: () => boolean) {
  switched ||= tryReadLocal(switchedKey) === "1";
  const document = view.document;
  let stopped = false;
  let timer = 0;
  let generation = 0;
  const kept = new Set<string>();
  let prompt: { id: string; remove(): void } | undefined;
  const available = () => !stopped && switched && !busy() && !document.hidden && playbackIsLocal();

  async function check(version: number) {
    const api = selector();
    if (!available() || !api?.getSelectedAudioOutputDevice || !api.setSelectedAudioOutputDevice) return;
    const id = outputId(await api.getSelectedAudioOutputDevice());
    if (version !== generation || !available()) return;
    if (prompt && prompt.id !== id) prompt.remove();
    if (!id || prompt || kept.has(id)) return;

    const { mount, container } = noticeSurface(document);
    const dialog = document.createElement("dialog");
    dialog.className = "release-dialog";
    dialog.setAttribute("aria-labelledby", "output-title");
    dialog.setAttribute("aria-describedby", "output-description");
    dialog.innerHTML = `
      <header><h2 id="output-title">Check Spotify's audio output</h2></header>
      <section class="release-content"><p id="output-description"></p></section>
      <form method="dialog" class="release-actions"><div class="release-actions-main">
        <button class="release-quiet" value="keep" autofocus>Keep current output</button>
        <button class="release-primary" value="switch">Switch to system default</button>
      </div></form>`;
    const name = recordingOutputs().find(device => device.id === id)?.description;
    dialog.querySelector("p")!.textContent = `Spotify is using ${name ? '"' + name + '"' : "a specific audio device"}. If you didn't intend this, you might not hear playback. Switch to your system default output?`;
    const remove = () => {
      dialog.onclose = null;
      mount.remove();
      prompt = undefined;
    };
    dialog.onkeydown = stopPropagation;
    dialog.onclose = async () => {
      remove();
      if (dialog.returnValue !== "switch") {
        kept.add(id);
        return;
      }
      try {
        if (!await checkLocalPlayback() || !available()) return;
        // A failed recording cleanup may have left Spotify at full volume.
        const recovery = JSON.parse(sessionStorage.getItem(recoveryKey) ?? "null");
        if (recovery?.recording === id) {
          if (!Number.isFinite(recovery.volume) || recovery.volume < 0 || recovery.volume > 1) throw new Error();
          await ensureSafeVolume(host, recovery.volume);
        }
        if (outputId(await api.getSelectedAudioOutputDevice()) !== id || !available()) return;
        await api.setSelectedAudioOutputDevice("", true);
        await new Promise(resolve => view.setTimeout(resolve, 600));
        if (available() && outputId(await api.getSelectedAudioOutputDevice()) === id)
          throw new Error("Output unchanged");
      } catch {
        if (!stopped) host.notifyError("Couldn't switch audio output. Check Spotify's volume and output device.");
      }
    };
    container.append(dialog);
    (document.fullscreenElement ?? document.body).append(mount);
    prompt = { id, remove };
    dialog.showModal();
  }

  function schedule() {
    const version = ++generation;
    view.clearTimeout(timer);
    if (!available()) return prompt?.remove();
    timer = view.setTimeout(() => void check(version).catch(ignoreFailure), 600);
  }
  const events = selector()?.getEvents?.();
  const unselect = events?.addListener("selectedDeviceChanged", schedule);
  const unwatch = watchLocalPlayback(schedule);
  view.addEventListener("focus", schedule);
  document.addEventListener("visibilitychange", schedule);
  schedule();
  return {
    schedule,
    dispose() {
      stopped = true;
      schedule();
      unselect?.();
      unwatch();
      view.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", schedule);
    },
  };
}

function rememberOutput(recording: string, original: string, volume: number) {
  const token = JSON.stringify({ recording, original, volume, session: crypto.randomUUID() });
  try { sessionStorage.setItem(recoveryKey, token); }
  catch { /* Normal cleanup still works without session storage. */ }
  return token;
}

function forgetOutput(token: string) {
  try {
    if (sessionStorage.getItem(recoveryKey) === token) sessionStorage.removeItem(recoveryKey);
  } catch { /* Storage may be unavailable during shutdown. */ }
}

async function ensureSafeVolume(host: Host, volume: number) {
  if (host.volume() <= volume + 0.001) return;
  // A concurrent Connect check can supersede the volume write on unlock.
  host.setVolume(volume);
  for (let i = 0; i < 30; i++) {
    await new Promise(resolve => setTimeout(resolve, 50));
    if (host.volume() <= volume + 0.001) return;
  }
  throw new Error("Check Spotify volume before switching outputs. Volume restoration failed.");
}

// A reload can terminate pagehide cleanup before Spotify finishes switching.
export async function recoverRecordingOutput(host: Host) {
  const api = selector();
  if (!api) return;
  let token: string | null;
  try { token = sessionStorage.getItem(recoveryKey); } catch { return; }
  if (!token) return;
  const { recording, original, volume } = JSON.parse(token);
  if (!recording || !isString(recording) || !isString(original) ||
      !Number.isFinite(volume) || volume < 0 || volume > 1) return forgetOutput(token);
  if (await api.getSelectedAudioOutputDevice() !== recording) return forgetOutput(token);
  rememberSwitch();
  if (!await checkLocalPlayback() || sessionStorage.getItem(recoveryKey) !== token) return;
  await ensureSafeVolume(host, volume);
  await restoreOutput(api, recording, original, () => sessionStorage.getItem(recoveryKey) === token && host.volume() <= volume + 0.001);
  forgetOutput(token);
}

async function restoreOutput(api: Selector, recording: string, original: string, safeVolume: () => boolean) {
  // Spotify's native output can lag behind its selected-device event.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const current = outputId(await api.getSelectedAudioOutputDevice());
      if (current === original) return;
      // Keep a different output chosen manually during the recording.
      if (current !== recording && current === outputId(api.selectedAudioDevice())) return;
      if (current === recording && safeVolume()) {
        await api.setSelectedAudioOutputDevice(original, false);
      }
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
      if (outputId(await api.getSelectedAudioOutputDevice()) === original) return;
    } catch {
      // A device switch can briefly leave Spotify's output service unavailable.
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
  throw new Error("Spotify couldn't restore your previous output. Check the output device and volume.");
}

export function recordingRoute(host: Host, id: string | undefined, fail: (message: string) => void, changed: () => void) {
  const selected = selector();
  if (id && (!selected?.setSelectedAudioOutputDevice || !selected.getSelectedAudioOutputDevice || !selected.selectedAudioDevice))
    throw new Error(unavailable);
  const api = id ? selected : undefined;
  const currentOutput = selected?.selectedAudioDevice?.();
  let original = outputId(currentOutput);
  const present = () => !id || recordingOutputs().some(device => device.id === id);
  let wanted = false;
  let locked = false;
  let stopped = false;
  let release: (() => Promise<void>) | undefined;
  let queue = Promise.resolve();

  async function acquire() {
    if (!wanted || stopped || release) return;
    if (!present() || !await checkLocalPlayback()) throw new Error(unavailable);
    const active = outputId(await api?.getSelectedAudioOutputDevice());
    // A new track can start while Spotify still reports the recording device.
    // Never replace the return destination with that temporary device.
    if (active !== id && active === outputId(api?.selectedAudioDevice())) original = active;
    const volume = host.volume();
    if (!wanted || stopped) return;
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error(unavailable);
    let unlock: (() => Promise<void>) | undefined;
    let unwatch: (() => void) | undefined;
    let unselect: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let recovery: string | undefined;
    release = async () => {
      clearTimeout(timer);
      unwatch?.();
      unselect?.();
      locked = false;
      const restored = unlock?.();
      changed();
      await restored;
      // Never redirect a still-loud stream to the previous speakers.
      if (unlock) await ensureSafeVolume(host, volume);
      if (api && id && original !== id) await restoreOutput(api, id, original, () => host.volume() <= volume + 0.001);
      if (recovery) forgetOutput(recovery);
    };
    if (!present()) throw new Error(unavailable);
    if (api && id && original !== id) recovery = rememberOutput(id, original, volume);
    if (api && id && active !== id) {
      await api.setSelectedAudioOutputDevice(id, false);
      rememberSwitch();
    }
    if (!wanted || stopped) return;
    const valid = () => api ? present() && api.selectedAudioDevice() === id : selected?.selectedAudioDevice?.() === currentOutput;
    if (await api?.getSelectedAudioOutputDevice() !== id || !await checkLocalPlayback() || !valid())
      throw new Error(unavailable);
    if (!wanted || stopped) return;
    const verify = () => { if (!valid()) fail("Recording stopped because the output changed or disconnected."); };
    unwatch = watchRecordingOutputs(verify);
    unselect = selected?.getEvents?.().addListener("selectedDeviceChanged", verify);
    unlock = host.lockVolume(recordingVolume, volume, () => wanted && !stopped && valid());
    if (!unlock) throw new Error("Couldn't lock recording volume.");
    locked = true;
    changed();
    timer = setTimeout(() => {
      if (host.volume() < 0.9999) fail("Spotify couldn't reach full recording volume.");
    }, 3000);
  }

  async function restore() {
    const cleanup = release;
    release = undefined;
    await cleanup?.();
  }

  function setActive(active: boolean) {
    if (active === wanted || stopped) return;
    wanted = active;
    queue = queue.then(active ? acquire : restore).catch(error => {
      wanted = false;
      stopped = true;
      fail(error instanceof Error ? error.message : unavailable);
      return restore().catch(() => fail("Check Spotify's output and volume. Restoration failed."));
    });
  }

  return {
    setActive,
    locked: () => locked && wanted,
    stop() {
      setActive(false);
      stopped = true;
      return queue;
    },
  };
}
