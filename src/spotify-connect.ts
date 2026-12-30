import { within } from "./request-timeout";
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
const deviceTimeoutMs = 1500;
let issued = 0;
let completed = 0;
let command = 0;
let lastPoll = 0;
let invalidThrough = 0;
let pendingPoll: Promise<boolean> | undefined;
let checkMs = 0;

// Only a scheduling hint. Commands still require a fresh device check.
export const localPlaybackCheckMs = () => checkMs;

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

export function checkLocalPlayback() {
  return checkPlayback(true);
}

async function checkPlayback(explicit = false) {
  const request = ++issued;
  if (explicit) command = request;
  else lastPoll = request;
  const start = performance.now();
  const here = await within(readLocalPlayback(), deviceTimeoutMs) ?? false;
  // A later poll may already be resolving a device transfer. Keep
  // the same deadline while waiting for its answer.
  if (explicit && here && request < lastPoll && completed < lastPoll) {
    await within(pendingPoll, Math.max(0, start + deviceTimeoutMs - performance.now()));
    if (completed < lastPoll) return false;
  }
  // An overlapping background poll can finish ahead of a command.
  // Require two local answers and uninterrupted local playback. A
  // newer command still supersedes the pending command.
  if (request <= invalidThrough) return false;
  if (!here) invalidThrough = request;
  if (request < completed) return here && local && command === request;
  completed = request;
  checkMs = performance.now() - start;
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
    const poll = () => {
      pendingPoll = checkPlayback();
      return pendingPoll;
    };
    void poll();
    timer = window.setInterval(poll, 500);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.clearInterval(timer);
      pendingPoll = undefined;
      invalidThrough = issued;
      local = false;
    }
  };
}

export function useLocalDevice() {
  return useSyncExternalStore(watchLocalPlayback, playbackIsLocal);
}
