import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AudioLines, ChevronDown, ChevronUp, Gauge, Headphones, Pause, Play, Square } from "lucide-react";
import { useSpotifyTooltip } from "../spotify-tooltip";
import { useCreatorEnvironment, useCreatorTick, type RecordingStatus } from "./environment";
import { creatorPlaybarSelector } from "./playbar";
import { RecordingDetails } from "./recording-meter";
import { formatTime } from "./ttml-creator-model";
import type { Track } from "./types";

export function CreatorSpeed({ speed, min, max, disabled, onChange }: {
  speed: number; min: number; max: number; disabled: boolean; onChange(value: number): void;
}) {
  return <label className="lyssna-editor-speed" title={disabled ? "Share Spotify audio or open a local file to change speed" : "Playback speed"}>
    <Gauge size={15} aria-hidden="true" />
    <input type="range" aria-label="Playback speed" min={min} max={max} step={0.05}
      value={speed} disabled={disabled}
      style={{ ["--range" as string]: `${((speed - min) / (max - min)) * 100}%` }}
      onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      onDoubleClick={() => onChange(1)}
      onPointerUp={(event) => event.currentTarget.blur()} />
    <output>{speed.toFixed(2)}×</output>
  </label>;
}

function CreatorAudioControls({ uri, onLoadAudio }: { uri?: string; onLoadAudio?: () => void }) {
  const { capture } = useCreatorEnvironment();
  const { status, message } = useSyncExternalStore(capture.subscribe, capture.state);
  const sharing = status === "live";
  const selecting = status === "selecting";
  const label = sharing ? "Stop sharing Spotify audio" : "Share Spotify audio";
  const notice = message || (sharing ? "Sharing Spotify audio" : selecting ? capture.sharePrompt : "");
  const ShareIcon = sharing ? Square : AudioLines;
  return <>
    <button type="button" className="lyssna-editor-audio-picker" disabled={!onLoadAudio} onClick={onLoadAudio}
      aria-label="Load audio" title="Open local audio for speed and spectrogram">
      <Headphones size={15} aria-hidden="true" /> <span>Load audio</span>
    </button>
    {(uri || sharing || selecting) && <button type="button" className="lyssna-editor-audio-picker"
      aria-label={label} title={label} aria-pressed={sharing} disabled={selecting}
      onClick={() => { if (sharing) void capture.stop(); else if (uri) capture.start(uri); }}>
      <ShareIcon size={15} aria-hidden="true" /> <span>{sharing ? "Stop sharing" : label}</span>
    </button>}
    {notice && <div className="ttml-bar-capture-status" data-status={status} role="status" title={notice}><span>{notice}</span></div>}
  </>;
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

export function TtmlBar({ playing, duration, peaks, spans, onSeek, recording, track, speedControl, here, transport }: {
  playing: boolean; duration: number; peaks: Uint8Array | null; spans: BarSpan[]; onSeek(ms: number): void;
  recording?: RecordingStatus;
  track: Track;
  speedControl: ReactNode;
  here: boolean;
  transport?: HTMLElement;
}) {
  const { view: window, read, manageStoredData, openAudio } = useCreatorEnvironment();
  const bar = useRef<HTMLDivElement>(null);
  const leading = useRef<HTMLDivElement>(null);
  const trailing = useRef<HTMLDivElement>(null);
  const wave = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const playedFill = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const painted = useRef<{ fraction: number; width: number; readout: number }>(undefined);
  const hover = useRef<HTMLDivElement>(null);
  const hoverLabel = useRef<HTMLSpanElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const drag = useRef<{ pointer: number; position: number }>(undefined);
  useLayoutEffect(() => {
    const element = bar.current;
    const left = leading.current;
    const right = trailing.current;
    if (!element || !left || !right) return;
    const playbar = transport?.closest(creatorPlaybarSelector);
    const hostColumn = transport?.parentElement;
    const align = () => {
      const bounds = element.getBoundingClientRect();
      const native = playbar?.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      const gap = Number.parseFloat(style.getPropertyValue("--ttml-bar-gap")) || 12;
      const minimum = Math.min(bounds.width, Number.parseFloat(style.getPropertyValue("--ttml-bar-min-width")) || 220);
      const minimumReach = Math.min(bounds.width / 2, (time.current?.offsetWidth ?? 0) + gap + 12);
      const midpoint = native ? native.left + native.width / 2 - bounds.left : bounds.width / 2;
      // Use the transport's midpoint. Keep the timestamps and a usable waveform
      // visible if Spotify's side controls leave too little room around it.
      const center = Math.max(minimumReach, Math.min(bounds.width - minimumReach, midpoint));
      const room = () => {
        const before = left.getBoundingClientRect().width;
        const after = right.getBoundingClientRect().width;
        return 2 * Math.min(center - before - (before ? gap : 0), bounds.width - center - after - (after ? gap : 0));
      };
      element.removeAttribute("data-icons-only");
      if (room() < minimum) element.setAttribute("data-icons-only", "");
      const available = room();
      const below = available < minimum;
      const timeline = below ? 2 * Math.min(center, bounds.width - center) : available;
      element.toggleAttribute("data-controls-below", below);
      element.toggleAttribute("data-controls-wrap", below && left.offsetWidth + gap + right.offsetWidth > bounds.width);
      element.style.setProperty("--ttml-timeline-start", `${center - timeline / 2}px`);
      element.style.setProperty("--ttml-timeline-width", `${timeline}px`);
    };
    const observer = new window.ResizeObserver(align);
    for (const target of [element, left, right, playbar, hostColumn, hostColumn?.previousElementSibling, hostColumn?.nextElementSibling]) {
      if (target) observer.observe(target);
    }
    align();
    return () => observer.disconnect();
  }, [transport, window]);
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
      if (time.current) time.current.textContent = formatTime(readout);
    }
    painted.current = { fraction, width, readout };
  }
  useCreatorTick(playing, true, paintPosition, 0);
  useLayoutEffect(() => { paintPosition(read()); }, [duration, playing, read, width]);

  function showHover(x?: number, position?: number) {
    if (!hover.current || !hoverLabel.current) return;
    hover.current.hidden = x === undefined;
    if (x === undefined || position === undefined) return;
    hover.current.style.transform = `translate3d(${x}px, 0, 0)`;
    hover.current.toggleAttribute("data-before", x + 88 > width);
    hoverLabel.current.textContent = formatTime(position);
  }

  const timeAt = (clientX: number) => {
    const box = wave.current!.getBoundingClientRect();
    const x = Math.min(width, Math.max(0, clientX - box.left - wave.current!.clientLeft));
    return { x, position: (x / Math.max(width, 1)) * duration };
  };
  return (
    <div className="ttml-bar" ref={bar}>
      <div className="ttml-bar-leading" ref={leading}>
        <CreatorAudioControls uri={here && duration > 0 ? track.uri : undefined} onLoadAudio={here ? openAudio : undefined} />
      </div>
      <div className="ttml-bar-timeline">
        <span className="ttml-bar-time" ref={time} />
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
            event.preventDefault();
            event.stopPropagation();
            onSeek(read() + (event.key === "ArrowLeft" ? -3000 : 3000));
          }}
        >
          <canvas ref={canvas} aria-hidden="true" />
          <div ref={playedFill} className="ttml-bar-played" aria-hidden="true" />
          <div ref={playhead} className="ttml-bar-playhead" aria-hidden="true" />
          <div ref={hover} className="ttml-bar-hover" aria-hidden="true" hidden><span ref={hoverLabel} /></div>
        </div>
        <span className="ttml-bar-time">{formatTime(duration)}</span>
      </div>
      <div className="ttml-bar-controls" ref={trailing}>
        {recording && <RecordingDetails view={window} track={{ uri: track.uri, name: track.name,
          artists: track.artists.map(({ name }) => name).join(", "), cover: track.album.images.find(({ url }) => url)?.url }}
          manageStoredData={manageStoredData} {...recording} />}
        {speedControl}
      </div>
    </div>
  );
}
