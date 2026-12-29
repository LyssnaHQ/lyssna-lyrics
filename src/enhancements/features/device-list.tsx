import { Spicetify } from "../compat";
import type { Root } from "../../host";
import { isLocalDevice, transferPlayback, type ConnectDevice } from "../../spotify-connect";
import { DeviceIcon, deviceKind } from "../device-icons";

let transferPending = false;

function deviceIcon(device: ConnectDevice | null | undefined, fallback: SVGElement | null) {
  const type = device?.type?.toLowerCase().replace(/[\s_-]/g, "") ?? "";
  const name = device?.name ?? "";
  const kind = device?.isGroup ? "group"
    : /\b(echo|alexa)\b/i.test(name) ? "alexa" : deviceKind(type);
  if (kind && device?.id !== "local_device") {
    return <DeviceIcon kind={kind} platform={device?.platform?.toLowerCase()} size={24} />;
  }
  return <span className="SpotifyPlusDevicePickerDefaultIcon" aria-hidden="true" ref={(node) => {
    if (node && fallback) node.replaceChildren(fallback.cloneNode(true));
  }} />;
}

function getDeviceLabel(device: ConnectDevice | null | undefined) {
  if (!device) return "No active device";
  if (isLocalDevice(device)) return "This computer";
  return device.name ?? "Unknown device";
}

// Connect can mutate its device objects between polls. Keep each row's
// displayed values and playback target together until the next render.
function snapshot(device: ConnectDevice, previous?: ConnectDevice | null) {
  const { id, name, type, platform, isGroup, isLocal, isDisabled, connectStateId } = device;
  if (previous && id === previous.id && name === previous.name && type === previous.type &&
      platform === previous.platform && isGroup === previous.isGroup && isLocal === previous.isLocal &&
      isDisabled === previous.isDisabled && connectStateId === previous.connectStateId) return previous;
  return { id, name, type, platform, isGroup, isLocal, isDisabled, connectStateId };
}

function deviceRow(device: ConnectDevice, fallback: SVGElement | null, onTransferred: () => void) {
  return (
    <button className="SpotifyPlusDevicePickerRow" type="button" key={device.id} disabled={device.isDisabled} onClick={async event => {
      if (transferPending) return;
      const button = event.currentTarget;
      transferPending = true;
      button.setAttribute("aria-busy", "true");
      try {
        await transferPlayback(device);
        onTransferred();
      } catch {
        Spicetify.showNotification?.("Lyssna Lyrics: failed to transfer playback", true);
      } finally {
        transferPending = false;
        button.removeAttribute("aria-busy");
      }
    }}>
      {deviceIcon(device, fallback)}
      <span>{getDeviceLabel(device)}</span>
    </button>
  );
}

// Retain only the current list. A device that moves gets a new row,
// and React still uses the device ID to preserve focus across reorders.
export function createDeviceList(contents: Root, button: HTMLElement, onTransferred: () => void) {
  let previous: ConnectDevice | null | undefined;
  let lastIcon: string | undefined;
  let targets: ConnectDevice[] | undefined;
  let rows: ReturnType<typeof deviceRow>[] = [];

  return (devices?: ConnectDevice[], active?: ConnectDevice | null) => {
    const fallback = button.querySelector("svg");
    const icon = fallback?.outerHTML;
    const activeDevice = active && snapshot(active, previous);
    let changed = icon !== lastIcon || activeDevice !== previous;
    const next: ConnectDevice[] = [];
    if (Array.isArray(devices)) {
      for (const device of devices) {
        if (!device?.id || device.id === active?.id || !(isLocalDevice(device) || device.name)) continue;
        const last = targets?.[next.length];
        const target = snapshot(device, last);
        if (target !== last) changed = true;
        next.push(target);
      }
    }
    if (!changed && targets?.length === next.length) return;

    rows = next.map((target, i) =>
      icon === lastIcon && target === targets?.[i] ? rows[i] : deviceRow(target, fallback, onTransferred)
    );
    previous = activeDevice;
    lastIcon = icon;
    targets = next;
    contents.render(<>
      <div className="SpotifyPlusDevicePickerCurrent">
        <div className="SpotifyPlusDevicePickerHeading">
          {deviceIcon(activeDevice, fallback)}
          <div className="SpotifyPlusDevicePickerHeadingContent">
            <div className="SpotifyPlusDevicePickerHeadingTitle">Current device</div>
            <div className="SpotifyPlusDevicePickerHeadingSubtitle">{getDeviceLabel(activeDevice)}</div>
          </div>
        </div>
      </div>
      <div className="SpotifyPlusDevicePickerSection">
        <div className="SpotifyPlusDevicePickerSectionHeading">Select another device</div>
        <div className="SpotifyPlusDevicePickerList lyssna-device-scroll">
          {rows.length ? rows : <div className="SpotifyPlusDevicePickerEmpty">No other available devices right now.</div>}
        </div>
      </div>
    </>);
  };
}
