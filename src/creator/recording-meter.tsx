import { recordingLabel } from "./captured-replay";
import { recordingAliases, recordingKey, watchRecordingMatches } from "./recording-identity";
import { Dropdown } from "../dropdown";
import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { AudioLines, ChevronRight, Download, HardDrive, RotateCcw, SkipForward, Square, Trash2 } from "lucide-react";
import { useAnchoredPopover } from "../anchored-popover";
import { readSettings, saveSettings } from "../settings";
import { Toggle } from "../lyssna/setting-row";
import { findPlaybarCover } from "../now-playing";
import type { RecordingStatus } from "./environment";
import { recordingExportEnabled, recordingFormats, type RecordingFormat } from "./recording-export";
import type { SpotifyCapture } from "./spotify-capture";

export function useRecordingKey(uri?: string | null) {
  return useSyncExternalStore(watchRecordingMatches, () => uri && recordingKey(uri));
}

export function useRecordingPopover(view: Window, alignRight?: boolean) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const button = trigger.current;
    const element = panel.current;
    if (!button || !element) return;
    button.popoverTargetElement = element;
    const syncOpen = () => setOpen(element.matches(":popover-open"));
    element.addEventListener("toggle", syncOpen);
    return () => {
      element.removeEventListener("toggle", syncOpen);
      button.popoverTargetElement = null;
    };
  }, []);
  useAnchoredPopover(view, open, trigger, panel, { alignRightTo: alignRight || undefined });

  return { trigger, panel, id, open, close: () => setOpen(false) };
}

export function RecordingMeter({ view, percent, isLegacy, legacyPercent, label, unit = "recorded", alignRight, children }: {
  view: Window; percent: number; isLegacy?: boolean; legacyPercent?: number; label: string; unit?: string; alignRight?: boolean;
  children: (controls: { id: string; close: () => void; trigger: HTMLButtonElement | null }) => ReactNode;
}) {
  const { trigger, panel, id, open, close } = useRecordingPopover(view, alignRight);
  const description = legacyPercent === undefined ? `${label}, ${percent}% ${unit}`
    : `${label}, V4 ${percent}% / older ${legacyPercent}%`;
  return <div className="ttml-recording" data-legacy={isLegacy || undefined}>
    <button type="button" className="ttml-recording-trigger" ref={trigger}
      aria-label={description} aria-expanded={open} aria-controls={id} title={description}>
      <span className="ttml-recording-ring" aria-hidden="true" data-complete={percent >= 100 || undefined}
        style={{ "--recorded": percent + "%", "--legacy-recorded": legacyPercent === undefined ? undefined : legacyPercent + "%" } as CSSProperties} />
      <span>{recordingLabel(percent, legacyPercent)}</span>
    </button>
    <div className="ttml-recording-popover" ref={panel} id={id} popover="auto" role="dialog" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{label}</h2>
      {open && children({ id, close, trigger: trigger.current })}
    </div>
  </div>;
}

export function RecordingTrack({ cover, page, name, artists }: { cover?: string; page?: Document; name: string; artists: string }) {
  const [failed, setFailed] = useState<string[]>([]);
  const [playbarCover] = useState(() => {
    if (!page) return;
    const image = findPlaybarCover(page)?.querySelector<HTMLImageElement>(":scope > img");
    return image?.currentSrc || image?.getAttribute("src");
  });
  const src = [cover, playbarCover].find((url) => url && !failed.includes(url));

  return <div className="ttml-recording-track">
    <span className="ttml-recording-cover" aria-hidden="true">
      {src ? <img key={src} src={src} alt="" onError={() => setFailed((previous) => [...previous, src])} />
        : <AudioLines size={22} />}
    </span>
    <div>
      <strong title={name}>{name}</strong>
      {artists && <span title={artists}>{artists}</span>}
    </div>
  </div>;
}

export function RecordingProgress({ id, percent, legacyPercent }: { id: string; percent: number; legacyPercent?: number }) {
  const complete = percent === 100;
  return <div className="ttml-recording-status">
    <span id={id}>{legacyPercent !== undefined ? "Recording V4 / Older recording" : complete ? "Full song saved on this device" : "Saved on this device"}</span>
    <span>{recordingLabel(percent, legacyPercent)}</span>
    <progress value={percent} max={100} aria-labelledby={id} />
  </div>;
}

export function RecordingDetails({ view, track, capture, percent, isLegacy, legacyPercent, deleting, returnToSpotify, remove, exportAudio,
  manageStoredData, message, start, stop, skipToMissing }: RecordingStatus & {
  view: Window; capture: SpotifyCapture; track?: { name: string; artists: string; cover?: string; uri: string };
  manageStoredData(trigger: HTMLElement | null): void;
}) {
  const [format, setFormat] = useState<RecordingFormat>("flac");
  const [exporting, setExporting] = useState(false);
  const [seeking, setSeeking] = useState(false);
  const [error, setError] = useState("");
  const { status, skipComplete, retryMissing } = useSyncExternalStore(capture.subscribe, capture.state);
  const shared = track && recordingAliases(recordingKey(track.uri)).length > 1;
  const complete = percent === 100;
  async function exportRecording() {
    setExporting(true);
    setError("");
    try { await exportAudio(format); }
    catch (why) { setError(why instanceof Error ? why.message : "Couldn’t export the recording."); }
    finally { setExporting(false); }
  }

  return <RecordingMeter view={view} percent={percent} isLegacy={isLegacy} legacyPercent={legacyPercent} label={isLegacy ? "Saved audio (older version)" : percent ? "Saved audio (V4)" : "Saved audio"}>
    {({ id, close, trigger }) => <>
      {track && <>
        <RecordingTrack key={track.uri} {...track} page={view.document} />
        <RecordingProgress id={`${id}-progress`} percent={percent} legacyPercent={legacyPercent} />
        {!!percent && shared && <p>Releases with the same ISRC share this recording. Deleting it affects all of them.</p>}
      </>}
      {message && <p role="status">{message}</p>}
      <div className="ttml-recording-actions">
        {start && <button type="button" onClick={start}><AudioLines size={15} aria-hidden="true" />Share Spotify audio</button>}
        {stop && <button type="button" onClick={stop}><Square size={14} aria-hidden="true" />Stop sharing Spotify audio</button>}
        {skipToMissing && <button type="button" disabled={seeking || deleting || exporting} onClick={async () => {
          setSeeking(true);
          setError("");
          try {
            if (await skipToMissing()) { trigger?.focus(); close(); }
            else setError("No missing section found.");
          } catch (why) { setError(why instanceof Error ? why.message : "Couldn’t find missing audio."); }
          finally { setSeeking(false); }
        }}><SkipForward size={15} aria-hidden="true" />{seeking ? "Finding missing audio…" : "Skip to missing"}</button>}
        <label className="ttml-recording-toggle" title="Retry missing audio up to three times per gap with more lead-in after a failed match, even in Reviewer mode or on Repeat One.">
          <span>Auto-retry missing audio</span>
          <Toggle label="Auto-retry missing audio" checked={retryMissing} onChange={checked => {
            try { saveSettings({ ...readSettings(), recording_retry_missing: checked }); }
            catch { setError("Couldn't save the retry setting."); }
          }} />
        </label>
        <label className="ttml-recording-toggle" title="Auto Record jumps to missing audio and skips to the next song as soon as V4 reaches 100%. Older recordings are upgraded.">
          <span>Skip if V4 is 100%</span>
          <Toggle label="Skip if V4 is 100%" checked={skipComplete} disabled={status !== "live"} onChange={capture.setSkipComplete} />
        </label>
        {returnToSpotify && <button type="button" className="ttml-recording-return" onClick={() => {
          returnToSpotify(); trigger?.focus(); close();
        }}><RotateCcw size={15} aria-hidden="true" />Return to Spotify playback</button>}
        {percent > 0 && recordingExportEnabled() && <div className="ttml-recording-export">
          <label>
            <Dropdown aria-label="Audio export format" value={format} disabled={exporting || deleting}
              onChange={choice => setFormat(choice as RecordingFormat)}>
              {Object.entries(recordingFormats).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Dropdown>
          </label>
          <button type="button" disabled={exporting || deleting || seeking} onClick={() => void exportRecording()}>
            <Download size={15} aria-hidden="true" />{exporting ? "Exporting…" : complete ? "Export audio" : "Export section"}
          </button>
        </div>}
        {error && <p className="ttml-recording-error" role="alert">{error}</p>}
      </div>
      <div className="ttml-recording-manage">
        {percent > 0 && <button type="button" className="ttml-recording-delete" disabled={deleting || exporting || seeking} onClick={() => void remove()}>
          <Trash2 size={15} aria-hidden="true" />{deleting ? "Deleting…" : "Delete recording"}
        </button>}
        <button type="button" onClick={() => { close(); manageStoredData(trigger); }}>
          <HardDrive size={15} aria-hidden="true" />Manage Stored Data<ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
    </>}
  </RecordingMeter>;
}
