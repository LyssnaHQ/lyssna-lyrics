import { useSyncExternalStore } from "react";
import { hosts } from "./host-react";

function connectApi(key: string) {
  type Client = { Platform?: Record<string, unknown> };
  return (hosts.SpotiKit as Client | undefined)?.Platform?.[key] ??
    (hosts.Spicetify as Client | undefined)?.Platform?.[key];
}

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
  return connectApi("ConnectDevicesAPI") as ConnectDevicesApi | undefined;
}

export function isLocalDevice(device: ConnectDevice) {
  return device.isLocal === true || device.id === "local_device";
}

export async function transferPlayback(device: ConnectDevice) {
  const transfer = connectApi("ConnectTransferAPI") as ConnectTransferApi | undefined;
  const connect = connectApi("ConnectAPI") as ConnectTransferApi | undefined;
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

export const localPlaybackMessage = "Select This computer in Spotify's device picker to use Lyssna playback controls.";

// Device changes can happen without a song or play/pause event. Poll only while
// a feature needs notifications. Commands always check Connect again before writing.
const listeners = new Set<() => void>();
let local = false;
let timer: number | undefined;
let issued = 0;
let completed = 0;

async function readLocalPlayback() {
  const api = getConnectDevicesApi();
  if (!api?.getActiveDevice) return false;
  const active = await api.getActiveDevice();
  if (!active?.id) return false;
  if (isLocalDevice(active)) return true;
  const here = (await api.getDevices?.())?.find(isLocalDevice);
  if (!here) return false;
  const current = await api.getActiveDevice();
  return !!current?.id && (isLocalDevice(current) || current.id === here.id || current.id === here.connectStateId);
}

export async function checkLocalPlayback() {
  const request = ++issued;
  let timeout: number | undefined;
  const here = await Promise.race([
    readLocalPlayback().catch(() => false),
    new Promise<boolean>(resolve => { timeout = window.setTimeout(() => resolve(false), 1500); }),
  ]);
  window.clearTimeout(timeout);
  if (request < completed) return false;
  completed = request;
  if (local !== here) {
    local = here;
    listeners.forEach(listener => listener());
  }
  return here;
}

export async function requireLocalPlayback() {
  if (!await checkLocalPlayback()) throw new Error(localPlaybackMessage);
}

export const playbackIsLocal = () => local;

export function watchLocalPlayback(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void checkLocalPlayback();
    timer = window.setInterval(checkLocalPlayback, 500);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.clearInterval(timer);
      local = false;
    }
  };
}

export function useLocalDevice() {
  return useSyncExternalStore(watchLocalPlayback, playbackIsLocal);
}
