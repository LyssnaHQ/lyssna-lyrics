import type { Host } from "../host";
import { checkLocalPlayback } from "../spotify-connect";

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

export function recordingRoute(host: Host, id: string | undefined, fail: (message: string) => void, changed: () => void) {
  const selected = selector();
  if (id && (!selected?.setSelectedAudioOutputDevice || !selected.getSelectedAudioOutputDevice || !selected.selectedAudioDevice))
    throw new Error(unavailable);
  const api = id ? selected : undefined;
  const currentOutput = selected?.selectedAudioDevice?.();
  const present = () => !id || recordingOutputs().some(device => device.id === id);
  let wanted = false;
  let locked = false;
  let stopped = false;
  let release: (() => Promise<void>) | undefined;
  let queue = Promise.resolve();

  async function acquire() {
    if (!wanted || stopped || release) return;
    if (!present() || !await checkLocalPlayback()) throw new Error(unavailable);
    const original = await api?.getSelectedAudioOutputDevice() ?? "";
    const volume = host.volume();
    if (!wanted || stopped) return;
    if (!Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error(unavailable);
    let unlock: (() => Promise<void>) | undefined;
    let unwatch: (() => void) | undefined;
    let unselect: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    release = async () => {
      clearTimeout(timer);
      unwatch?.();
      unselect?.();
      locked = false;
      const restored = unlock?.();
      changed();
      await restored;
      // Never redirect a still-loud stream to the previous speakers.
      if (unlock && volume < 1 && !(Math.abs(host.volume() - volume) <= 0.001))
        throw new Error("Check Spotify volume before switching outputs. Volume restoration failed.");
      if (api && original !== id && await api.getSelectedAudioOutputDevice() === id)
        await api.setSelectedAudioOutputDevice(original, false);
    };
    if (!present()) throw new Error(unavailable);
    if (api && id && original !== id) await api.setSelectedAudioOutputDevice(id, false);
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
