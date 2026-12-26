import { artistLabel } from "../spotify-song";
import { cancelEvent } from "../listen";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AudioLines, ChevronDown, ChevronUp, Gauge, Headphones, Pause, Play, Square } from "lucide-react";
import { useSpotifyTooltip } from "../spotify-tooltip";
import { logCreatorTiming } from "../diagnostics";
import { useAnchoredPopover } from "../anchored-popover";
import { useCreatorEnvironment, useCreatorTick, type RecordingStatus } from "./environment";
import { playbarSelectors } from "../playbar-controls";
import { RecordingDetails } from "./recording-meter";
import { formatTime } from "./ttml-creator-model";
import type { Shortcut } from "./creator-shortcuts";
import type { Track } from "./types";

export function CreatorSpeed({ speed, min, max, disabled, onChange }: {
  speed: number; min: number; max: number; disabled: boolean; onChange(value: number): void;
}) {
  const { view } = useCreatorEnvironment();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useAnchoredPopover(view, open, trigger, panel);
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const observer = new view.ResizeObserver(([entry]) => {
      if (!entry.contentRect.width) setOpen(false);
    });
    observer.observe(trigger.current);
    return () => observer.disconnect();
  }, [open, view]);
  const slider = <label title={disabled ? "Share Spotify audio or open a local file to change speed" : "Playback speed"}>
    <Gauge size={15} aria-hidden="true" />
    <input type="range" aria-label="Playback speed" min={min} max={max} step={0.05}
      value={speed} disabled={disabled}
      style={{ ["--range" as string]: `${((speed - min) / (max - min)) * 100}%` }}
      onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      onDoubleClick={() => onChange(1)}
      onPointerUp={(event) => event.currentTarget.blur()} />
    <output>{speed.toFixed(2)}×</output>
  </label>;
  return <div className="lyssna-editor-speed" data-disabled={disabled || undefined}>
    {slider}
    <button type="button" ref={trigger} disabled={disabled} aria-expanded={open}
      aria-label={`Playback speed, ${speed}×`} title="Playback speed" onClick={() => setOpen(!open)}>
      <Gauge size={15} aria-hidden="true" />{speed}×
    </button>
    {open && <div ref={panel} className="ttml-speed-panel" popover="auto" role="dialog" aria-label="Playback speed"
      onToggle={event => { if ((event.nativeEvent as ToggleEvent).newState === "closed") setOpen(false); }}>
      {slider}
    </div>}
  </div>;
}

export function CreatorAudioFooter({ uri, canLoadAudio, transport, children, showShortcut }: {
  showShortcut: (id: Shortcut) => boolean;
  uri?: string; canLoadAudio: boolean; transport?: HTMLElement; children?: ReactNode;
}) {
  const { capture, openAudio, view, editorScale } = useCreatorEnvironment();
  const { status, message } = useSyncExternalStore(capture.subscribe, capture.state);
  const sharing = status === "live";
  const selecting = status === "selecting";
  const label = sharing ? "Stop sharing Spotify audio" : "Share Spotify audio";
  const notice = message || (sharing ? "Sharing Spotify audio" : selecting ? capture.sharePrompt : "");
  const ShareIcon = sharing ? Square : AudioLines;
  const showAudio = showShortcut("audio");
  const showShare = sharing || selecting || (!!uri && showShortcut("share"));
  const hasTools = !!children;
  const footer = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLDivElement>(null);
  const tools = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = footer.current;
    const audioTools = audio.current;
    const spectrumTools = tools.current;
    if (!row || !audioTools) return;
    const creator = row.closest<HTMLElement>(".ttml-creator");
    const playbar = transport?.closest(playbarSelectors.bar);

    const audioMinimum = (showAudio ? 36 : 0) + (showShare ? 36 : 0) + (notice ? 92 : 0);
    const audioButtons = audioTools.querySelectorAll(":scope > button");
    // The live collection follows shortcut changes between resize callbacks.
    const spectrumButtons = spectrumTools?.getElementsByClassName("ttml-spectrum-tool") ?? [];
    const overflows = (group: HTMLElement | null) => !!group && group.scrollWidth > group.clientWidth;

    const fit = () => {
      const bounds = row.getBoundingClientRect();
      const player = transport?.getBoundingClientRect();
      if (player && playbar && creator) {
        const clearance = Math.max(34, playbar.getBoundingClientRect().top - player.top + 6);
        creator.style.setProperty("--transport-clearance", (clearance / editorScale) + "px");
      }
      const left = player ? (player.left - bounds.left) / editorScale - 12 : 0;
      const right = player ? (bounds.right - player.right) / editorScale - 12 : 0;
      const beside = !!player?.width && left >= audioMinimum && (!spectrumTools || right >= spectrumButtons.length * 36);
      row.toggleAttribute("data-beside-transport", beside);
      if (beside) {
        row.style.setProperty("--transport-left-space", `${left}px`);
        row.style.setProperty("--transport-right-space", `${Math.max(0, right)}px`);
      }
      audioTools.removeAttribute("data-wrap");
      spectrumTools?.removeAttribute("data-wrap");
      for (const button of audioButtons) button.removeAttribute("data-icon-only");
      for (const button of spectrumButtons) button.removeAttribute("data-icon-only");

      const compact = (buttons: Iterable<Element>, group: HTMLElement | null) => {
        for (const button of buttons) {
          const overflow = beside ? overflows(group) : overflows(audioTools) || overflows(spectrumTools);
          if (!overflow) return false;
          button.setAttribute("data-icon-only", "");
        }
        return true;
      };
      // Beside the transport each group has its own width budget.
      const allAudioCompact = compact(audioButtons, audioTools);
      if (beside || allAudioCompact) compact(spectrumButtons, spectrumTools);
      audioTools.toggleAttribute("data-wrap", overflows(audioTools));
      spectrumTools?.toggleAttribute("data-wrap", overflows(spectrumTools));
    };
    const observer = new view.ResizeObserver(fit);
    observer.observe(row);
    observer.observe(audioTools);
    if (spectrumTools) observer.observe(spectrumTools);
    if (transport) observer.observe(transport);
    if (playbar) observer.observe(playbar);
    const labels = new view.MutationObserver(fit);
    if (spectrumTools) labels.observe(spectrumTools, { childList: true, characterData: true, subtree: true });
    fit();
    return () => {
      observer.disconnect();
      labels.disconnect();
      creator?.style.removeProperty("--transport-clearance");
    };
  }, [transport, view, showAudio, showShare, notice, hasTools, editorScale]);

  return <div className="ttml-spectrum-footer" ref={footer}>
    <div ref={audio} className="ttml-audio-tools" role="group" aria-label="Audio controls">
      {showAudio && <button type="button" className="lyssna-editor-audio-picker" disabled={!canLoadAudio} onClick={openAudio}
        aria-label="Load audio" title="Open local audio for speed and spectrogram">
        <Headphones size={15} aria-hidden="true" /> <span>Load audio</span>
      </button>}
      {showShare && <button type="button" className="lyssna-editor-audio-picker"
        aria-label={label} title={label} aria-pressed={sharing} disabled={selecting}
        onClick={() => { if (sharing) void capture.stop(); else if (uri) capture.start(uri); }}>
        <ShareIcon size={15} aria-hidden="true" /> <span>{sharing ? "Stop sharing" : label}</span>
      </button>}
      {notice && <div className="ttml-bar-capture-status" data-status={status} role="status" title={notice}><span>{notice}</span></div>}
    </div>
    {hasTools && <div ref={tools} className="ttml-spectrum-tools" role="group" aria-label="Spectrogram controls">{children}</div>}
  </div>;
}

export function CreatorPlay({ playing, onToggle }: { playing: boolean; onToggle(): void }) {
  const label = playing ? "Pause" : "Play";
  const button = useSpotifyTooltip(label);
  return <button ref={button} type="button" className="ttml-bar-play" onClick={onToggle} aria-label={label}>
    {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
  </button>;
}

export function CreatorSpectrogramToggle({ open, id, onToggle }: { open: boolean; id: string; onToggle(): void }) {
  const label = open ? "Hide the spectrogram" : "Show the spectrogram";
  const button = useSpotifyTooltip(label);
  return <button ref={button} type="button" className="lyssna-playbar-view-button" aria-label={label} aria-expanded={open}
    aria-controls={open ? id : undefined} onClick={onToggle}>
    {open ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
  </button>;
}

export interface BarSpan {
  start: number;
  end: number;
  current: boolean;
}

export function TtmlBar({ playing, duration, peaks, spans, onSeek, recording, track, speedControl }: {
  playing: boolean; duration: number; peaks: Uint8Array | null; spans: BarSpan[]; onSeek(ms: number): void;
  recording?: RecordingStatus;
  track: Track;
  speedControl: ReactNode;
}) {
  const { view: window, read, capture, manageStoredData } = useCreatorEnvironment();
  const wave = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playedFill = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const millis = useRef<HTMLSpanElement>(null);
  const painted = useRef<{ fraction: number; width: number; readout: number; playing: boolean }>(undefined);
  const hover = useRef<HTMLDivElement>(null);
  const hoverLabel = useRef<HTMLSpanElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const drag = useRef<{ pointer: number; position: number }>(undefined);
  useEffect(() => {
    const element = wave.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Keep the waveform geometry independent of playhead and hover updates.
  const envelope = useMemo(() => {
    if (!width || !height) return;
    const middle = height / 2;
    const reach = middle - 4;
    const columns = Math.ceil(width);
    const level = new Float32Array(columns + 1);
    for (let left = 0; left <= columns; left++) {
      let loud = 0;
      if (peaks?.length) {
        const from = Math.floor((left / width) * peaks.length);
        const to = Math.max(
          from + 1,
          Math.floor(((left + 1) / width) * peaks.length),
        );
        for (let index = from; index < to && index < peaks.length; index++)
          loud = Math.max(loud, peaks[index] / 255);
      }
      level[left] = loud;
    }
    const path = new Path2D();
    path.moveTo(0, middle);
    for (let left = 0; left <= columns; left++) {
      const near =
        (level[Math.max(0, left - 1)] +
          level[left] * 2 +
          level[Math.min(columns, left + 1)]) /
        4;
      path.lineTo(left, middle - Math.max(0.5, near * reach));
    }
    for (let left = columns; left >= 0; left--) {
      const near =
        (level[Math.max(0, left - 1)] +
          level[left] * 2 +
          level[Math.min(columns, left + 1)]) /
        4;
      path.lineTo(left, middle + Math.max(0.5, near * reach));
    }
    path.closePath();
    return path;
  }, [width, height, peaks]);
  useLayoutEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || !envelope) return;
    const scale = window.devicePixelRatio;
    if (element.width !== Math.round(width * scale))
      element.width = Math.round(width * scale);
    if (element.height !== Math.round(height * scale))
      element.height = Math.round(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, height);
    const span = Math.max(1, duration);
    const x = (ms: number) => (Math.min(span, Math.max(0, ms)) / span) * width;
    context.fillStyle = "#1ed76066";
    context.fill(envelope);
    for (const line of spans) {
      if (!line.current) continue;
      const left = x(line.start);
      const right = Math.max(left + 1, x(line.end));
      context.fillStyle = "#1ed76033";
      context.fillRect(left, 0, right - left, height);
      context.fillStyle = "#1ed76099";
      context.fillRect(left, 0, 1, height);
      context.fillRect(right - 1, 0, 1, height);
    }
  }, [width, height, envelope, spans, duration, window]);

  function paintPosition(raw: number) {
    const shown = Math.min(duration, Math.max(0, drag.current?.position ?? raw));
    const fraction = shown / Math.max(1, duration);
    const previous = painted.current;
    if (previous?.fraction !== fraction && playedFill.current) playedFill.current.style.transform = `scaleX(${fraction})`;
    if ((previous?.fraction !== fraction || previous.width !== width) && playhead.current) {
      playhead.current.style.transform = `translate3d(${fraction * width}px, 0, 0)`;
    }
    // Keep the marker smooth while the text and accessible value update less often.
    const position = Math.round(shown);
    const readout = !playing || drag.current || !previous || Math.abs(position - previous.readout) >= 50
      ? position : previous.readout;
    if (previous?.readout !== readout) {
      wave.current?.setAttribute("aria-valuenow", String(readout));
      const formatted = formatTime(readout);
      if (time.current) time.current.textContent = formatted.slice(0, -4);
      if (millis.current) millis.current.textContent = formatted.slice(-4);
    }
    if (!playing && previous && !drag.current && (previous.playing || previous.readout !== readout)) {
      logCreatorTiming?.(window, previous.playing ? "pause-marker" : "paused-position", {
        positionMs: readout, previousMarkerMs: Math.round(previous.fraction * duration),
      });
    }
    painted.current = { fraction, width, readout, playing };
  }
  useCreatorTick(playing, true, paintPosition, 0);
  useLayoutEffect(() => { paintPosition(read()); }, [duration, playing, read, width]);

  function showHover(x?: number, position?: number) {
    if (!hover.current || !hoverLabel.current) return;
    hover.current.hidden = x === undefined;
    if (x === undefined || position === undefined) return;
    hover.current.style.transform = `translate3d(${x}px, 0, 0)`;
    hover.current.style.setProperty("--hover-offset", `${Math.max(-x, Math.min(4, width - x - 84))}px`);
    hoverLabel.current.textContent = formatTime(position);
  }

  const timeAt = (clientX: number) => {
    const box = wave.current!.getBoundingClientRect();
    const x = Math.min(width, Math.max(0, clientX - box.left - wave.current!.clientLeft));
    return { x, position: (x / Math.max(width, 1)) * duration };
  };
  const total = formatTime(duration);
  return (
    <div className="ttml-bar">
      <div className="ttml-bar-timeline">
        <span className="ttml-bar-time"><span ref={time} /><span ref={millis} /></span>
        <div
          ref={wave}
          className={`ttml-bar-wave${peaks ? "" : " loading"}`}
          role="slider"
          aria-label="Song position"
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={0}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { pointer: event.pointerId, position: timeAt(event.clientX).position };
            showHover();
            paintPosition(read());
          }}
          onPointerMove={(event) => {
            const { x, position } = timeAt(event.clientX);
            if (!drag.current) showHover(x, position);
            else if (drag.current.pointer === event.pointerId) {
              drag.current.position = position;
              paintPosition(read());
            }
          }}
          onPointerLeave={() => showHover()}
          onPointerUp={(event) => {
            if (drag.current?.pointer !== event.pointerId) return;
            drag.current = undefined;
            onSeek(timeAt(event.clientX).position);
            paintPosition(read());
          }}
          onLostPointerCapture={(event) => {
            if (drag.current?.pointer !== event.pointerId) return;
            drag.current = undefined;
            paintPosition(read());
          }}
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            cancelEvent(event);
            onSeek(read() + (event.key === "ArrowLeft" ? -3000 : 3000));
          }}
        >
          <canvas ref={canvas} aria-hidden="true" />
          <div ref={playedFill} className="ttml-bar-played" aria-hidden="true" />
          <div ref={playhead} className="ttml-bar-playhead" aria-hidden="true" />
          <div ref={hover} className="ttml-bar-hover" aria-hidden="true" hidden><span ref={hoverLabel} /></div>
        </div>
        <span className="ttml-bar-time" title={total}>{total.slice(0, -4)}<span>{total.slice(-4)}</span></span>
      </div>
      <div className="ttml-bar-controls">
        {recording && <RecordingDetails view={window} capture={capture} track={{ uri: track.uri, name: track.name,
          artists: artistLabel(track.artists), cover: track.album.images.find(({ url }) => url)?.url }}
          manageStoredData={manageStoredData} {...recording} />}
        {speedControl}
      </div>
    </div>
  );
}
