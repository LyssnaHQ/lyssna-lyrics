import type { Host } from "../host";
import { whatsNewBell } from "../whats-new-topbar";
import { RecordingMeter, RecordingTrack } from "./recording-meter";

export type ExportTrack = { title: string; artists?: string; cover?: string };

export function exportProgress(host: Host, controller: AbortController) {
  const slot = document.createElement("div");
  slot.className = "lyssna-auto-record-slot";
  const root = host.mount(slot);
  function place() {
    const nav = document.querySelector(".main-globalNav-contentRight, .main-topBar-topbarContentRight, #global-nav-bar");
    const bell = nav?.querySelector(whatsNewBell);
    let anchor = bell?.closest("button") ?? bell;
    const row = anchor?.closest(".main-actionButtons");
    while (row && anchor?.parentElement && anchor.parentElement !== row && anchor.parentElement.querySelectorAll("button").length === 1)
      anchor = anchor.parentElement;
    if (anchor) anchor.before(slot);
    else (nav ?? document.body).append(slot);
    slot.classList.toggle("floating", !nav);
  }
  place();
  return {
    update(track: ExportTrack | null, done: number, total: number) {
      if (!slot.isConnected) place();
      const percent = Math.floor(100 * done / Math.max(1, total));
      root.render(<RecordingMeter view={window} percent={percent} label="Exporting" unit="processed" alignRight>
        {({ id }) => <>
          {track ? <RecordingTrack key={done} name={track.title} artists={track.artists ?? ""} cover={track.cover} />
            : <strong>Finishing archive...</strong>}
          <div className="ttml-recording-status">
            <span id={id}>{done} of {total} processed</span>
            <span>{percent}%</span>
            <progress value={done} max={total} aria-labelledby={id} />
          </div>
          <button type="button" style={{ justifySelf: "start" }}
            onClick={() => controller.abort()}>Cancel export</button>
        </>}
      </RecordingMeter>);
    },
    close() { root.unmount(); slot.remove(); },
  };
}
