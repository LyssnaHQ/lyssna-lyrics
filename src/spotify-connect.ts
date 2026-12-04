import { Spicetify } from "./enhancements/compat";

export type ConnectDevice = {
  id: string;
  name?: string;
  type?: string;
  platform?: string;
  isGroup?: boolean;
  isLocal?: boolean;
  isDisabled?: boolean;
  connectStateId?: string;
};

type ConnectDevicesApi = {
  getDevices?(): ConnectDevice[] | Promise<ConnectDevice[]>;
  getActiveDevice?(): ConnectDevice | null | Promise<ConnectDevice | null>;
};

type ConnectTransferApi = {
  pullToLocalDevice?(loggingParams: { interactionId: string }, action: "move-playback"): Promise<void>;
  transferPlayback?(deviceId: string, loggingParams: { interactionId: string }): Promise<void>;
};

export function getConnectDevicesApi() {
  return Spicetify.Platform?.ConnectDevicesAPI as ConnectDevicesApi | undefined;
}

export function isLocalDevice(device: ConnectDevice) {
  return device.isLocal === true || device.id === "local_device";
}

export async function transferPlayback(device: ConnectDevice) {
  const transfer = Spicetify.Platform?.ConnectTransferAPI as ConnectTransferApi | undefined;
  const connect = Spicetify.Platform?.ConnectAPI as ConnectTransferApi | undefined;
  const logging = { interactionId: "" };
  const local = isLocalDevice(device);
  if (local) {
    const pullApi = transfer?.pullToLocalDevice ? transfer : connect;
    // Spotify's local row pulls the current session into this client.
    if (pullApi?.pullToLocalDevice) return pullApi.pullToLocalDevice(logging, "move-playback");
  }

  const transferApi = transfer?.transferPlayback ? transfer : connect;
  if (!transferApi?.transferPlayback) throw new Error("transferPlayback unavailable");
  return transferApi.transferPlayback((local && device.connectStateId) || device.id, logging);
}

export async function movePlaybackHere(signal: AbortSignal, onTransfer: () => void) {
  const devices = getConnectDevicesApi();
  if (!devices?.getActiveDevice) return;
  const readActive = devices.getActiveDevice.bind(devices);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
  let timer: number | undefined;
  let abort: () => void = () => {};
  try {
    deadline.throwIfAborted();
    const stopped = new Promise<never>((_, reject) => {
      abort = () => reject(deadline.reason);
      deadline.addEventListener("abort", abort, { once: true });
    });
    await Promise.race([stopped, (async () => {
      const active = await readActive();
      deadline.throwIfAborted();
      if (!active?.id || isLocalDevice(active)) return;

      const local = (await devices.getDevices?.())?.find(isLocalDevice);
      const isHere = (device: ConnectDevice | null) => !!device &&
        (isLocalDevice(device) || device.id === local?.id || device.id === local?.connectStateId);
      const current = await readActive();
      deadline.throwIfAborted();
      if (!current?.id || isHere(current)) return;

      onTransfer();
      await transferPlayback(local ?? { id: "local_device" });
      while (!deadline.aborted) {
        if (isHere(await readActive())) return;
        deadline.throwIfAborted();
        await new Promise<void>(resolve => { timer = window.setTimeout(resolve, 200); });
      }
    })()]);
  } catch {
    signal.throwIfAborted();
    throw new Error("Spotify couldn't move playback to this computer. Select This computer in Spotify's device picker and try again.");
  } finally {
    deadline.removeEventListener("abort", abort);
    window.clearTimeout(timer);
  }
}
