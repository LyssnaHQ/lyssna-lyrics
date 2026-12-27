import { ignoreFailure } from "./ignore-failure";

type AudioOutput = { id: string; name?: string; fullName?: string };
type OutputEvents = { addListener(event: string, listener: () => void): () => void };
type OutputPlatform = {
  AudioOutputDevicesAPI?: { getDevices?(): AudioOutput[] };
  ExclusiveModeAPI?: {
    getEvents?(): OutputEvents;
    getSelectedAudioOutputDevice?(): Promise<string | undefined>;
  };
};

function outputPlatform() {
  const client = globalThis as { Spicetify?: { Platform?: OutputPlatform }; SpotiKit?: { Platform?: OutputPlatform } };
  return client.Spicetify?.Platform ?? client.SpotiKit?.Platform;
}

const label = (name?: string) => name?.trim().normalize("NFC").toLowerCase() || "";

async function browserSink(platform: OutputPlatform, deviceId: string) {
  const device = platform.AudioOutputDevicesAPI?.getDevices?.().find(output => output.id === deviceId);
  const name = label(device?.fullName) || label(device?.name);
  if (!name || !navigator.mediaDevices) return;
  // Browser output identifiers are origin-specific. Match the endpoint's full label.
  const outputs = (await navigator.mediaDevices.enumerateDevices()).filter(output =>
    output.kind === "audiooutput" && output.deviceId && output.deviceId !== "default" &&
    output.deviceId !== "communications" && label(output.label) === name);
  if (outputs.length === 1) return outputs[0].deviceId;
}

export function watchWrappedAudioOutput(elements: HTMLMediaElement[], setAudible: (audible: boolean) => void) {
  const platform = outputPlatform();
  const selector = platform?.ExclusiveModeAPI;
  if (!platform || !selector?.getSelectedAudioOutputDevice) {
    setAudible(true);
    return () => {};
  }
  const readOutput = selector.getSelectedAudioOutputDevice.bind(selector);
  let generation = 0;
  let pending = Promise.resolve();
  const update = () => {
    const current = ++generation;
    setAudible(false);
    pending = pending.then(async () => {
      if (current !== generation) return;
      const selected = await readOutput();
      const sink = selected && selected !== "default" ? await browserSink(platform, selected) : "";
      if (current !== generation || sink === undefined) return;
      if (sink && elements.some(element => typeof element.setSinkId !== "function")) return;
      await Promise.all(elements.map(element =>
        typeof element.setSinkId === "function" && element.sinkId !== sink ? element.setSinkId(sink) : undefined));
      if (current === generation) setAudible(true);
    }).catch(ignoreFailure);
  };
  const events = selector.getEvents?.();
  const stopSelection = events?.addListener("selectedDeviceChanged", update);
  const stopDevices = events?.addListener("deviceListChanged", update);
  navigator.mediaDevices?.addEventListener("devicechange", update);
  update();
  return () => {
    generation++;
    stopSelection?.();
    stopDevices?.();
    navigator.mediaDevices?.removeEventListener("devicechange", update);
  };
}
