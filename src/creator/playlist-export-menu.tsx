import { useEffect, useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { useRecordingPopover } from "./recording-meter";
import { Dropdown } from "../dropdown";
import { recordingExportEnabled, recordingFormats, type RecordingFormat } from "./recording-export";

type Props = {
  count: number;
  total: number;
  start(format: RecordingFormat): Promise<{ count: number; failed: number }>;
};

export function PlaylistExportMenu({ count, total, start }: Props) {
  const { trigger, panel, id, open } = useRecordingPopover(window);
  const [format, setFormat] = useState<RecordingFormat>("flac");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);

  async function submit() {
    if (busy || !count || !recordingExportEnabled()) return;
    panel.current?.hidePopover();
    setMessage("");
    setBusy(true);
    try {
      const result = await start(format);
      setMessage(result.count + " exported" + (result.failed ? ", " + result.failed + " failed" : ""));
    } catch (error) {
      setMessage(error instanceof Error && error.name === "AbortError" ? "Cancelled" :
        error instanceof Error ? error.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="lyssna-playlist-export" ref={trigger} aria-controls={id}
      aria-expanded={open} aria-haspopup="dialog" disabled={busy}>
      <Download size={16} />{busy ? "Exporting..." : "Export playlist"}<ChevronDown size={14} />
    </button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-label="Export playlist" className="ttml-recording-popover">
      {open && <>
        <h2>Export playlist</h2>
        <div className="ttml-recording-status">
          <span id={id + "-count"}>{count} of {total} songs fully recorded</span>
          <span>{total ? Math.floor(count * 100 / total) : 0}%</span>
          <progress value={count} max={total || 1} aria-labelledby={id + "-count"} />
        </div>
        <p>Includes full recordings only, plus M3U8 and JSON playlists in the original order.</p>
        <div className="ttml-recording-export">
          <Dropdown aria-label="Audio export format" value={format} onChange={value => setFormat(value as RecordingFormat)}>
            {Object.entries(recordingFormats).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </Dropdown>
          <button type="button" disabled={!count || busy} onClick={submit}><Download size={15} />Export ZIP</button>
        </div>
      </>}
    </div>
    {message && <span role="status">{message}</span>}
  </>;
}
