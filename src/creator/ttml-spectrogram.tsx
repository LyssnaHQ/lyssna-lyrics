import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRightToLine, AudioLines, Crosshair, Eye, EyeOff, Headphones, MicVocal, Plus, Settings2, Square, Trash2 } from "lucide-react";
import { useCreatorEnvironment, useCreatorTick, type CreatorScrub } from "./environment";
import { useEnhancedPerformance } from "../enhancements/config";
import { pitchBands, spectrumFrequency, spectrumFrequencyPosition, voiceSpectrumFrequency, voiceSpectrumFrequencyPosition } from "./audio";
import { gridStep, snapTime, type Beat } from "./beat-tempo";
import { useBeatMetronome } from "./beat-metronome";
import { BeatControls } from "./ttml-beat-controls";
import { readTimingView, saveTimingView } from "./ttml-timing-view";
import { assistSpectrumTiming, type TimingSpectrumTile } from "./spectrum-timing";
import type { TimingAssistance } from "./timing-assistance";
import { useLiveSpectrum } from "./live-spectrum";
import { useAnchoredPopover } from "../anchored-popover";
import { LIVE_TILE_MS } from "./spectrum-storage";
import { COLOR_STOPS_KEY, colourIndex, DEFAULT_STOPS, MAX_STOPS, PALETTES, PALETTE_KEY,
  paletteGradient, paletteStops, paletteTable, validColorStops, validPalette, type ColorStop, type Palette } from "./spectrum-palette";
import {
  type CreatorLine,
  type Cursor,
  formatTime,
  lineSpan,
  moveEdge,
  panUnit,
} from "./ttml-creator-model";

const AUDIO_TILE_MS = 1250;
const FOLLOW_AFTER_MS = 5000;
const DETAIL = [256, 512, 1024, 2048];
const ROWS = 384;
const SPOTIFY_DETAIL = 512;
const AUDIO_GAIN_CENTER = 0.5;
const AUDIO_GAIN_EXPONENT = 4;
const FREQUENCY_LABELS = [50, 100, 250, 500, 1000, 2500, 5000, 10000, 20000];
const VOICE_FREQUENCY_LABELS = [80, 250, 500, 1000, 2000, 4000, 8000];
const RULER = 30;
const SNAP_PX = 7;
const MIN_ZOOM = 50;
const MAX_ZOOM = 10000;
const TILE_CACHE_BYTES = 32 * 1024 * 1024;
const NOTES = "C C# D D# E F F# G G# A A# B".split(" ");

export function noteName(hz: number) {
  if (hz < 8) return "";
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${NOTES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export type VocalKind = "main" | "overlap" | "background";

/**
 * Header rows for each line's words: lead vocals share the top row, a lead
 * line whose words are sung over another's drops to the next free row, and
 * background vocals sit in rows under the lead lines they overlap. Overlap
 * counts timed words only; a line's span can reach past its last word.
 */
export function vocalLanes(
  lines: CreatorLine[],
): { lane: number; kind: VocalKind }[] {
  const words = lines.map((line) => {
    const timed = line.units.flatMap((unit) =>
      unit.start !== undefined &&
      unit.end !== undefined &&
      unit.end > unit.start
        ? [{ start: unit.start, end: unit.end }]
        : [],
    );
    const span = timed.length ? null : lineSpan(line);
    return span && span.end > span.start ? [span] : timed;
  });
  const clash = (a: number, b: number) =>
    words[a].some((one) =>
      words[b].some((two) => one.start < two.end && two.start < one.end),
    );
  const lanes = lines.map(() => ({ lane: 0, kind: "main" as VocalKind }));
  const order = (background: boolean) =>
    lines
      .map((line, index) => index)
      .filter(
        (index) =>
          lines[index].background === background && words[index].length,
      )
      .sort((a, b) => words[a][0].start - words[b][0].start);
  const place = (rows: number[][], index: number, from: number) => {
    let lane = from;
    while (rows[lane]?.some((other) => clash(index, other))) lane++;
    (rows[lane] ??= []).push(index);
    return lane;
  };
  const leads = order(false);
  const leadRows: number[][] = [];
  for (const index of leads) {
    const lane = place(leadRows, index, 0);
    lanes[index] = { lane, kind: lane ? "overlap" : "main" };
  }
  const backingRows: number[][] = [];
  for (const index of order(true)) {
    const under = leads
      .filter((other) => clash(index, other))
      .reduce((deepest, other) => Math.max(deepest, lanes[other].lane), 0);
    lanes[index] = {
      lane: place(backingRows, index, under + 1),
      kind: "background",
    };
  }
  return lanes;
}

export function rulerStep(zoom: number) {
  return (
    [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000, 30000].find(
      (ms) => (ms / 1000) * zoom >= 90,
    ) ?? 60000
  );
}

const tiles = new Map<string, Uint16Array>();
let tileBytes = 0;
function keep(key: string, data: Uint16Array) {
  tileBytes -= tiles.get(key)?.byteLength ?? 0;
  tiles.delete(key);
  tiles.set(key, data);
  tileBytes += data.byteLength;
  while (tileBytes > TILE_CACHE_BYTES) {
    const oldest = tiles.keys().next().value!;
    tileBytes -= tiles.get(oldest)!.byteLength;
    tiles.delete(oldest);
  }
}

function stored<T>(
  key: string,
  fallback: T,
  valid: (value: unknown) => boolean,
) {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return valid(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Settings still apply for this session.
  }
}
function useStored<T>(
  key: string,
  fallback: T,
  valid: (value: unknown) => boolean,
) {
  const [value, setValue] = useState<T>(() => stored(key, fallback, valid));
  const set = useCallback((next: T) => {
    setValue(next);
    store(key, next);
  }, [key]);
  return [value, set] as const;
}
const isNumber = (value: unknown) => typeof value === "number";
const isBoolean = (value: unknown) => typeof value === "boolean";

const Tile = memo(function Tile({
  data,
  columns,
  rows,
  left,
  width,
  table,
  gain,
  revision,
}: {
  data: Uint16Array;
  columns: number;
  rows: number;
  left: number;
  width: number;
  table: Uint8ClampedArray;
  gain: number;
  revision?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const image = context.createImageData(columns, rows);
    const pixels = new Uint32Array(image.data.buffer);
    const palette = new Uint32Array(table.buffer);
    for (let index = 0; index < pixels.length; index++) pixels[index] = palette[colourIndex(data[index], gain)];
    context.putImageData(image, 0, 0);
  }, [data, columns, rows, table, gain, revision]);
  return (
    <canvas
      ref={canvas}
      className="ttml-spectrum-tile"
      width={columns}
      height={rows}
      style={{ left, width }}
    />
  );
});

interface Drag {
  at: Cursor;
  edge: "start" | "end" | "word";
  from: number;
  x: number;
  pointerId: number;
}

interface RulerDrag {
  pointerId: number;
  startX: number;
  position?: number;
  audio?: CreatorScrub;
}

export const TtmlSpectrogram = memo(function TtmlSpectrogram({
  id,
  uri,
  duration,
  offset,
  beat,
  onBeat,
  divide,
  onDivide,
  timingAssistance,
  playing,
  lines,
  cursor,
  picked,
  selectedWords,
  onSeek,
  onLines,
  onCursor,
  onPickWord,
  onMergeWords,
  onPlayUnit,
  onLoadAudio,
  transport,
  canCapture,
}: {
  id: string;
  uri: string;
  duration: number;
  offset: number;
  beat?: Beat;
  onBeat: (next?: Beat) => void;
  divide: number;
  onDivide: (next: number) => void;
  timingAssistance: TimingAssistance;
  playing: boolean;
  lines: CreatorLine[];
  cursor: Cursor;
  picked: ReadonlySet<number>;
  selectedWords: readonly Cursor[];
  onSeek: (ms: number) => void;
  onLines: (lines: CreatorLine[]) => void;
  onCursor: (at: Cursor) => void;
  onPickWord: (event: React.MouseEvent, at: Cursor) => boolean;
  onMergeWords: (event: React.MouseEvent, at: Cursor) => boolean;
  onPlayUnit: (at: Cursor) => void;
  onLoadAudio?: () => void;
  transport?: HTMLElement;
  canCapture: boolean;
}) {
  const { view: window, read, spectrogram, spectrumKey: audioKey, spectrumAudioUri, beginScrub } = useCreatorEnvironment();
  const enhancePerformance = useEnhancedPerformance();
  const localAudio = spectrumAudioUri === uri;
  const canShare = canCapture && duration > 0;
  const [preferVoice, setVoice] = useStored("lyssna.ttml-spectrum-voice", false, isBoolean);
  const liveSpectrum = useLiveSpectrum(uri, canShare, !localAudio && preferVoice);
  const captureLabel = liveSpectrum.status === "live" ? "Stop sharing" : "Share Spotify audio";
  const captureMessage = liveSpectrum.message || (liveSpectrum.status === "selecting" ? liveSpectrum.sharePrompt
    : liveSpectrum.status === "live" ? "Sharing Spotify audio" : "");
  const hasCaptureMessage = !!captureMessage;
  const tools = useRef<HTMLDivElement>(null);
  const footer = useRef<HTMLDivElement>(null);
  const showShare = canShare || liveSpectrum.status === "live";
  useLayoutEffect(() => {
    const row = tools.current;
    const bar = footer.current;
    if (!row || !bar) return;
    const fit = () => {
      if (transport) {
        const bounds = bar.getBoundingClientRect();
        const player = transport.getBoundingClientRect();
        const inset = Math.max(0, player.right - bounds.left + 12);
        const buttonCount = showShare ? 8 : 7;
        const minimumWidth = buttonCount * 36 + 8 + (hasCaptureMessage ? 104 : 0);
        const docked = player.width > 0 && bounds.width - inset >= minimumWidth;
        bar.toggleAttribute("data-beside-transport", docked);
        if (docked) bar.style.setProperty("--transport-inset", `${inset}px`);
        else bar.style.removeProperty("--transport-inset");
      }
      row.removeAttribute("data-icons-only");
      row.toggleAttribute("data-icons-only", row.scrollWidth > row.clientWidth);
    };
    const observer = new window.ResizeObserver(fit);
    observer.observe(bar);
    if (transport) observer.observe(transport);
    observer.observe(row);
    fit();
    return () => {
      observer.disconnect();
      bar.removeAttribute("data-beside-transport");
      bar.style.removeProperty("--transport-inset");
    };
  }, [captureLabel, hasCaptureMessage, showShare, transport, window]);
  const liveCapture = !localAudio && (liveSpectrum.hasSaved || liveSpectrum.status === "live");
  const pitch = !localAudio && !liveCapture;
  const voice = localAudio ? preferVoice : liveSpectrum.voice;
  const spectrumKey = `${liveCapture ? "live" : pitch ? "spotify-pitch" : audioKey}${voice ? ":voice" : ""}`;
  const rows = pitch ? pitchBands : ROWS;
  const asked = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const requests = asked.current;
    return () => { for (const request of requests.values()) request.abort(); requests.clear(); };
  }, [uri, spectrumKey]);
  const [height, setHeight] = useStored(
    "lyssna.ttml-spectrum-height",
    240,
    isNumber,
  );
  const [audioGain, setAudioGain] = useStored("lyssna.ttml-spectrum-gain", AUDIO_GAIN_CENTER, isNumber);
  const [pitchGain, setPitchGain] = useStored("lyssna.ttml-pitch-gain", 1, isNumber);
  const gain = pitch ? pitchGain : audioGain;
  const setGain = pitch ? setPitchGain : setAudioGain;
  const [palette, setPalette] = useStored<Palette>(PALETTE_KEY, "icy", validPalette);
  const [customStops, setCustomStops] = useStored(COLOR_STOPS_KEY, DEFAULT_STOPS, validColorStops);
  const [follow, setFollow] = useStored(
    "lyssna.ttml-spectrum-follow",
    true,
    isBoolean,
  );
  const [everyLine, setEveryLine] = useStored(
    "lyssna.ttml-spectrum-every-line",
    true,
    isBoolean,
  );
  const [pinned, setPinned] = useStored("lyssna.ttml-spectrum-centered", false, isBoolean);
  const centered = pinned && canCapture;
  const [manualSnap, setManualSnap] = useStored("lyssna.ttml-spectrum-snap", false, isBoolean);
  const snap = timingAssistance.mode === "beat" || (timingAssistance.mode === "off" && manualSnap);
  const [savedView] = useState(() => readTimingView(uri));
  const [beatPreview, setBeatPreview] = useState<Beat>();
  const [ticking, setTicking] = useState(false);
  const drawnBeat = beatPreview ?? beat;
  useBeatMetronome(ticking && canCapture, drawnBeat);
  const [zoom, setZoom] = useState(() => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM,
    savedView.spectrum?.zoom ?? stored("lyssna.ttml-spectrum-zoom", 200, isNumber),
  )));
  const [scroll, setScroll] = useState(() => (savedView.spectrum?.leftMs ?? 0) * zoom / 1000);
  const [{ width, height: plotAreaHeight }, setPlotSize] = useState({ width: 0, height: 0 });
  const [settings, setSettings] = useState(false);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const colorsPanel = useRef<HTMLDivElement>(null);
  const colorsId = useId();
  useAnchoredPopover(window, settings, settingsButton, colorsPanel);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragMoved = useRef(false);
  const [preview, setPreview] = useState<CreatorLine[] | null>(null);
  const [, setLoaded] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const spectrum = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const beatLayer = useRef<HTMLCanvasElement>(null);
  const drawRuler = useRef<(left: number) => void>(undefined);
  const drawBeats = useRef<(left: number) => void>(undefined);
  const ruler = useRef<HTMLCanvasElement>(null);
  const rulerBacking = useRef<OffscreenCanvas>(undefined);
  const rulerDrag = useRef<RulerDrag>(undefined);
  const rulerTip = useRef<HTMLDivElement>(null);
  const playhead = useRef<HTMLDivElement>(null);
  const painted = useRef<{ x: number; readout: number }>(undefined);
  const hoverLine = useRef<HTMLDivElement>(null);
  const hoverTip = useRef<HTMLDivElement>(null);
  const hoverPoint = useRef<{ x: number; y: number }>(undefined);
  const hoverFrame = useRef(0);
  const target = useRef({ zoom, scroll });
  const live = useRef({ zoom, scroll, width, duration, centered, offset, onSeek });
  live.current = { zoom, scroll, width, duration, centered, offset, onSeek };
  const panTimer = useRef<number>(undefined);
  const saveTimer = useRef<number>(undefined);

  const span = (atZoom: number) => (live.current.duration / 1000) * atZoom;
  const clampScroll = (value: number, atZoom: number) => {
    const { centered, width } = live.current;
    const lead = centered ? width / 2 : 0;
    return Math.max(-lead, Math.min(value, span(atZoom) - (centered ? lead : width)));
  };
  const updateViewport = (nextZoom: number, nextScroll: number, continuous = false) => {
    if (nextZoom !== target.current.zoom) {
      store("lyssna.ttml-spectrum-zoom", nextZoom);
      setZoom(nextZoom);
    }
    const left = clampScroll(nextScroll, nextZoom);
    target.current = { zoom: nextZoom, scroll: left };
    if (content.current) content.current.style.transform = `translate3d(${-left}px, 0, 0)`;
    drawRuler.current?.(left);
    drawBeats.current?.(left);
    if (!continuous || Math.abs(left - live.current.scroll) >= 28) setScroll(left);
  };
  const rememberViewport = () => {
    const { zoom, scroll } = target.current;
    saveTimingView(uri, { spectrum: { zoom, leftMs: scroll * 1000 / zoom } });
  };

  useEffect(() => {
    const element = area.current;
    const panel = spectrum.current;
    if (!element || !panel) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setPlotSize({ width, height });
    });
    observer.observe(element);
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.composedPath().includes(element)) return;
      event.preventDefault();
      browsed.current = performance.now();
      const goal = target.current;
      if (event.ctrlKey) {
        // Spotify also handles Ctrl+Wheel on window and ignores defaultPrevented.
        event.stopPropagation();
        if (!event.deltaY) return;
        const box = element.getBoundingClientRect();
        const x = live.current.centered ? box.width / 2 : Math.max(0, Math.min(box.width, event.clientX - box.left));
        const at = (goal.scroll + x) / goal.zoom;
        const zoomTo = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, goal.zoom * (event.deltaY < 0 ? 1.15 : 0.85)),
        );
        updateViewport(zoomTo, at * zoomTo - x);
      } else {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1;
        updateViewport(goal.zoom, goal.scroll + (event.deltaY + event.deltaX) * unit);
        if (live.current.centered) {
          window.clearTimeout(panTimer.current);
          panTimer.current = window.setTimeout(() => {
            panTimer.current = undefined;
            const { zoom, scroll } = target.current;
            const { width, offset, onSeek, centered } = live.current;
            if (centered) onSeek((scroll + width / 2) * 1000 / zoom - offset);
          }, 110);
        }
      }
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(rememberViewport, 350);
    };
    panel.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => {
      observer.disconnect();
      panel.removeEventListener("wheel", wheel, true);
      window.clearTimeout(panTimer.current);
      window.clearTimeout(saveTimer.current);
      rememberViewport();
    };
  }, []);

  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!width) return;
    const { zoom, scroll } = target.current;
    const left = centered ? (read() + offset) * zoom / 1000 - width / 2 : scroll;
    updateViewport(zoom, left);
  }, [centered, width, duration]);

  const last = useRef(read() + offset);
  // Scrolling away while the song plays holds the view for a while before
  // following the playhead again.
  const browsed = useRef(savedView.spectrum ? performance.now() : -Infinity);
  const paintPosition = (shown: number) => {
    const x = centered && !drag && !rulerDrag.current ? target.current.scroll + width / 2 : shown / 1000 * zoom;
    const previous = painted.current;
    if (previous?.x !== x && playhead.current) playhead.current.style.transform = `translate3d(${x}px, 0, 0)`;
    const position = Math.round(Math.max(0, Math.min(duration, shown)));
    const readout = !playing || rulerDrag.current || !previous || Math.abs(position - previous.readout) >= 100
      ? position : previous.readout;
    if (previous?.readout !== readout) ruler.current?.setAttribute("aria-valuenow", String(readout));
    painted.current = { x, readout };
  };
  useCreatorTick(playing, true, raw => {
    const shown = rulerDrag.current?.position ?? raw + offset;
    if (centered && width && !drag && !rulerDrag.current && panTimer.current === undefined) {
      const nextZoom = target.current.zoom;
      const left = clampScroll(shown * nextZoom / 1000 - width / 2, nextZoom);
      if (Math.abs(left - target.current.scroll) >= 0.25) updateViewport(nextZoom, left, true);
    }
    paintPosition(shown);
    if (centered && hoverPoint.current) paintHover();
    const jumped = Math.abs(shown - last.current) > 1000;
    last.current = shown;
    if (!width || drag || rulerDrag.current || centered) return;
    const x = (shown / 1000) * target.current.zoom;
    const view = target.current.scroll;
    const outside = x < view || x > view + width - 24;
    const resting = performance.now() - browsed.current >= FOLLOW_AFTER_MS;
    // Reopening the creator while paused starts the view at the playhead.
    const opening = !placed.current;
    placed.current = true;
    if (outside && ((follow && playing && resting && (!opening || !savedView.spectrum)) || (!opening && jumped) || (opening && !savedView.spectrum)))
      updateViewport(target.current.zoom, x - width * 0.1);
  }, 0);

  const tileMs = localAudio ? AUDIO_TILE_MS : LIVE_TILE_MS;
  const tilePx = (tileMs / 1000) * zoom;
  // FFT window length sets the actual time resolution. Cap the sampling
  // density so extreme zoom does not recalculate near-identical columns.
  const detail = pitch ? SPOTIFY_DETAIL : voice ? Math.min(512, DETAIL.find(columns => columns >= tilePx * window.devicePixelRatio) ?? 512)
    : DETAIL.find(columns => columns >= tilePx * window.devicePixelRatio) ?? DETAIL.at(-1)!;
  const failureKey = `${spectrumKey}|${uri}`;
  const tileCount = Math.ceil(duration / tileMs);
  const firstTile = Math.max(0, Math.floor(scroll / tilePx) - 1);
  const lastTile = Math.min(
    tileCount - 1,
    Math.ceil((scroll + width) / tilePx) + 1,
  );
  const visible: TimingSpectrumTile[] = [];
  for (let index = firstTile; width && index <= lastTile; index++) {
    if (liveCapture) {
      const captured = liveSpectrum.tiles.get(index);
      if (captured) {
        const { levels, filled } = captured.tile;
        visible.push({ index, data: levels, columns: filled.length, rows: levels.length / filled.length, filled, revision: captured.revision });
      }
      continue;
    }
    const key = `${spectrumKey}|${uri}|${index}|${detail}`;
    let data = tiles.get(key);
    let columns = detail;
    if (!data && !pitch)
      for (const other of DETAIL.toReversed()) {
        const fallback = tiles.get(`${spectrumKey}|${uri}|${index}|${other}`);
        if (fallback) {
          data = fallback;
          columns = other;
          break;
        }
      }
    if (data) visible.push({ index, data, columns, rows });
  }
  const loadLiveTiles = liveSpectrum.load;
  useEffect(() => {
    if (liveCapture && width) return loadLiveTiles(firstTile, lastTile);
  }, [liveCapture, loadLiveTiles, firstTile, lastTile, width]);
  useEffect(() => {
    if (liveCapture || !width || failed === failureKey) return;
    const needed = new Map<string, number>();
    for (let index = firstTile; index <= lastTile; index++) needed.set(`${failureKey}|${index}|${detail}`, index);
    for (const [key, request] of asked.current) {
      if (needed.has(key)) continue;
      request.abort();
      asked.current.delete(key);
    }
    for (const [key, index] of needed) {
      if (tiles.has(key) || asked.current.has(key)) continue;
      const request = new AbortController();
      asked.current.set(key, request);
      spectrogram(uri, index * tileMs, (index + 1) * tileMs, detail, rows, request.signal, voice)
        .then((data) => {
          if (!request.signal.aborted && data.length === detail * rows) {
            keep(key, data);
            setLoaded((count) => count + 1);
          }
        })
        .catch(() => { if (!request.signal.aborted) setFailed(failureKey); })
        .finally(() => { if (asked.current.get(key) === request) asked.current.delete(key); });
    }
  }, [uri, firstTile, lastTile, detail, rows, width, failed, failureKey, spectrogram, liveCapture, tileMs, voice]);

  const table = useMemo(() => paletteTable(palette, customStops), [palette, customStops]);
  const paletteRamp = useMemo(() => paletteGradient(paletteStops(palette, customStops)), [palette, customStops]);

  function updateColorStop(index: number, patch: Partial<ColorStop>) {
    setCustomStops(customStops.map((stop, at) => at === index ? { ...stop, ...patch } : stop));
  }

  function addColorStop() {
    if (customStops.length >= MAX_STOPS) return;
    const sorted = customStops.toSorted((left, right) => left.position - right.position);
    const positions = [0, ...sorted.map(stop => stop.position), 1];
    let position = 0.5;
    let gap = 0;
    for (let index = 1; index < positions.length; index++) {
      const span = positions[index] - positions[index - 1];
      if (span <= gap) continue;
      gap = span;
      position = (positions[index] + positions[index - 1]) / 2;
    }
    const at = Math.round(position * 255) * 4;
    const color = "#" + Array.from(table.subarray(at, at + 3), byte => byte.toString(16).padStart(2, "0")).join("");
    setCustomStops([...customStops, { position: Math.round(position * 1000) / 1000, color }]);
  }

  useLayoutEffect(() => {
    const element = ruler.current;
    const output = element?.getContext("2d");
    if (!element || !output || !width) return;
    const scale = window.devicePixelRatio;
    const deviceWidth = Math.round(width * scale);
    const deviceHeight = Math.round(RULER * scale);
    if (element.width !== deviceWidth) element.width = deviceWidth;
    if (element.height !== deviceHeight) element.height = deviceHeight;
    // Offscreen text avoids synchronously resolving the editor's document
    // styles every time the visible time range moves.
    const backing = enhancePerformance && typeof window.OffscreenCanvas === "function"
      ? rulerBacking.current ??= new window.OffscreenCanvas(deviceWidth, deviceHeight)
      : undefined;
    if (backing) {
      if (backing.width !== deviceWidth) backing.width = deviceWidth;
      if (backing.height !== deviceHeight) backing.height = deviceHeight;
    }
    const context = backing?.getContext("2d") ?? output;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, RULER);
    const step = rulerStep(zoom);
    const minor = step / 5;
    context.font = "10px system-ui, sans-serif";
    context.textBaseline = "top";
    drawRuler.current = left => {
      context.clearRect(0, 0, width, RULER);
      const from = Math.max(0, Math.floor(((left / zoom) * 1000) / minor) * minor);
      const to = Math.min(duration, ((left + width) / zoom) * 1000);
      for (let ms = from; ms <= to; ms += minor) {
        const x = Math.round((ms / 1000) * zoom - left) + 0.5;
        const major = Math.abs(ms / step - Math.round(ms / step)) < 1e-6;
        context.fillStyle = major ? "#ffffff8c" : "#ffffff40";
        context.fillRect(x, major ? RULER - 12 : RULER - 5, 1, major ? 12 : 5);
        if (major) {
          context.fillStyle = "#ffffffb3";
          context.fillText(formatTime(Math.round(ms)), x + 3, 8);
        }
      }
      if (backing && context !== output) {
        output.clearRect(0, 0, deviceWidth, deviceHeight);
        output.drawImage(backing, 0, 0);
      }
    };
    drawRuler.current(target.current.scroll);
    return () => { drawRuler.current = undefined; };
  }, [zoom, width, duration, window, enhancePerformance]);

  useLayoutEffect(() => {
    const canvas = beatLayer.current;
    const context = canvas?.getContext("2d");
    const height = Math.max(0, plotAreaHeight - RULER);
    if (!canvas || !context || !width || !height || !drawnBeat) return;
    const scale = window.devicePixelRatio;
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    const step = gridStep(drawnBeat, divide);
    const anchor = drawnBeat.offsetMs + offset;
    const stride = step * zoom / 1000 >= 10 ? 1 : step * divide * zoom / 1000 >= 10 ? divide : divide * 4;
    drawBeats.current = left => {
      context.clearRect(0, 0, width, height);
      const first = Math.max(0, left * 1000 / zoom);
      const end = Math.min(duration, (left + width) * 1000 / zoom);
      for (let index = Math.ceil((first - anchor) / (step * stride)) * stride; anchor + index * step <= end; index += stride) {
        const x = Math.round((anchor + index * step) * zoom / 1000 - left);
        context.fillStyle = index % (divide * 4) === 0 ? "#ffe4a780" : index % divide === 0 ? "#ffe4a74a" : "#ffe4a725";
        context.fillRect(x, 0, 1, height);
      }
    };
    drawBeats.current(target.current.scroll);
    return () => { drawBeats.current = undefined; };
  }, [divide, drawnBeat, duration, offset, plotAreaHeight, width, window, zoom]);

  useLayoutEffect(() => {
    paintPosition(rulerDrag.current?.position ?? read() + offset);
  }, [centered, zoom, offset, duration, playing, read, width]);

  useLayoutEffect(() => {
    const cancel = () => {
      const active = rulerDrag.current;
      rulerDrag.current = undefined;
      if (rulerTip.current) rulerTip.current.hidden = true;
      active?.audio?.finish();
    };
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      cancel();
    };
  }, [uri, window]);

  const timeAt = (clientX: number) => {
    const box = area.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(box.width, clientX - box.left));
    const position = target.current;
    return Math.max(0, Math.min(duration, ((position.scroll + x) / position.zoom) * 1000));
  };
  const scrub = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const up = (done: PointerEvent) => {
      window.removeEventListener("pointerup", up);
      onSeek(timeAt(done.clientX) - offset);
    };
    window.addEventListener("pointerup", up);
  };

  const startRulerDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || rulerDrag.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    rulerDrag.current = { pointerId: event.pointerId, startX: event.clientX };
    clearHover();
  };
  const moveRulerDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const active = rulerDrag.current;
    if (active?.pointerId !== event.pointerId) return;
    if (active.position === undefined) {
      if (Math.abs(event.clientX - active.startX) < 3) return;
      active.audio = beginScrub(uri);
    }
    const position = timeAt(event.clientX);
    if (position === active.position) return;
    active.position = position;
    paintPosition(position);
    if (rulerTip.current) {
      rulerTip.current.hidden = false;
      rulerTip.current.style.left = `${position / 1000 * zoom - target.current.scroll}px`;
      rulerTip.current.textContent = formatTime(Math.round(position));
    }
    active.audio?.preview(Math.max(0, position - offset));
  };
  const finishRulerDrag = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const active = rulerDrag.current;
    if (active?.pointerId !== event.pointerId) return;
    rulerDrag.current = undefined;
    if (rulerTip.current) rulerTip.current.hidden = true;
    const position = event.type === "pointerup" ? Math.max(0, timeAt(event.clientX) - offset) : undefined;
    if (active.audio) active.audio.finish(position);
    else if (position !== undefined) onSeek(position);
  };

  const grab = (event: React.PointerEvent, at: Cursor, edge: Drag["edge"]) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const from =
      lines[at.line]?.units[at.unit]?.[edge === "end" ? "end" : "start"];
    if (from === undefined) return;
    clearHover();
    dragMoved.current = false;
    setDrag({ at, edge, from, x: event.clientX, pointerId: event.pointerId });
  };
  // Playback moves the playhead every frame; reading it through refs keeps
  // the drag listeners, and the edit in progress, alive while it plays.
  const dragState = { lines, zoom, read, offset, onLines, beat, snap, divide, duration, timingAssistance, visible, tileMs, voice, pitch };
  const dragging = useRef(dragState);
  dragging.current = dragState;
  useEffect(() => {
    if (!drag) return;
    let lastX = drag.x;
    const edit = (x: number, snapping: boolean, detach: boolean) => {
      const { lines, zoom, read, offset, beat, snap, divide, duration, timingAssistance, visible, tileMs, voice, pitch } = dragging.current;
      let time = drag.from + ((x - drag.x) / zoom) * 1000;
      if (snapping) {
        if (snap && beat) time = snapTime(beat, divide, time, offset, duration) ?? time;
        else if (timingAssistance.mode === "spectrum") {
          const boundary = pitch ? undefined
            : assistSpectrumTiming(visible, tileMs, time - offset, drag.edge === "end", voice, timingAssistance);
          if (boundary !== undefined) time = boundary + offset;
        } else {
          const position = read() + offset;
          if (Math.abs(((time - position) / 1000) * zoom) < SNAP_PX) time = position;
        }
      }
      // Alt drags the word or edge free of the syllable touching it.
      return drag.edge === "word" ? panUnit(lines, drag.at, time, detach) : moveEdge(lines, drag.at, drag.edge, time, detach);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      if (!dragMoved.current && Math.abs(event.clientX - drag.x) < 3) return;
      dragMoved.current = true;
      lastX = event.clientX;
      setPreview(edit(lastX, event.shiftKey, event.altKey));
    };
    const changeSnap = (event: KeyboardEvent) => {
      if (event.key === "Shift" && dragMoved.current && !event.repeat)
        setPreview(edit(lastX, event.shiftKey, event.altKey));
    };
    const finish = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      if (event.type === "pointerup" && dragMoved.current) {
        const { lines, onLines } = dragging.current;
        const next = edit(event.clientX, event.shiftKey, event.altKey);
        if (next !== lines) onLines(next);
      }
      setDrag(null);
      setPreview(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("keydown", changeSnap, true);
    window.addEventListener("keyup", changeSnap, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("keydown", changeSnap, true);
      window.removeEventListener("keyup", changeSnap, true);
    };
  }, [drag]);

  const shownLines = preview ?? lines;
  const ms = (time: number) => (time / 1000) * zoom;
  const viewportBuffer = centered ? 56 : 0;
  const fromMs = ((scroll - viewportBuffer) / zoom) * 1000;
  const toMs = ((scroll + width + viewportBuffer) / zoom) * 1000;
  const selectedKeys = useMemo(() => new Set(selectedWords.map(({ line, unit }) => `${line}:${unit}`)), [selectedWords]);
  const lanes = useMemo(() => vocalLanes(shownLines), [shownLines]);
  const spans = useMemo(() => shownLines.map(line => lineSpan(line)), [shownLines]);
  const visibleLines = shownLines.flatMap((line, lineIndex) => {
    const chosen = lineIndex === cursor.line || picked.has(lineIndex);
    const span = everyLine || chosen ? spans[lineIndex] : null;
    return span && span.end >= fromMs && span.start <= toMs
      ? [{ line, lineIndex, span, chosen }]
      : [];
  });
  const segments = visibleLines.flatMap(({ line, lineIndex, span, chosen }) => {
    const timed = line.units.some(
      (unit) => unit.start !== undefined && unit.end !== undefined,
    );
    // Line-synced lyrics only time the line, so it shows as one block.
    if (!timed)
      return span.end > span.start
        ? [
            {
              key: `${lineIndex}:line`,
              ...lanes[lineIndex],
              at: { line: lineIndex, unit: 0 },
              text: line.units
                .map((unit, index) =>
                  index && !unit.joined ? ` ${unit.text}` : unit.text,
                )
                .join(""),
              start: span.start,
              end: span.end,
              roman: line.romanization,
              chosen,
              current: false,
              whole: true,
            },
          ]
        : [];
    return line.units.flatMap((unit, unitIndex) =>
      unit.start === undefined ||
      unit.end === undefined ||
      unit.end < fromMs ||
      unit.start > toMs
        ? []
        : [
            {
              key: `${lineIndex}:${unitIndex}`,
              ...lanes[lineIndex],
              at: { line: lineIndex, unit: unitIndex },
              text: unit.text,
              start: unit.start,
              end: unit.end,
              roman: unit.roman,
              chosen,
              current: lineIndex === cursor.line && unitIndex === cursor.unit,
              whole: false,
            },
          ],
    );
  });

  const resize = (event: React.PointerEvent) => {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = spectrum.current?.offsetHeight ?? height;
    let next = startHeight;
    const move = (moved: PointerEvent) => {
      next = Math.round(
        Math.max(120, Math.min(560, startHeight + startY - moved.clientY)),
      );
      setHeight(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      setHeight(next);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  };

  function paintHover() {
    const point = hoverPoint.current;
    const line = hoverLine.current;
    const tip = hoverTip.current;
    if (!line || !tip) return;
    if (!point || !area.current) {
      if (!line.hidden) line.hidden = tip.hidden = true;
      return;
    }
    const box = area.current.getBoundingClientRect();
    const x = point.x - box.left;
    const y = point.y - box.top;
    const left = target.current.scroll;
    const time = ((left + x) / zoom) * 1000;
    const band = Math.max(0, Math.min(1, 1 - (y - RULER) / Math.max(1, plotAreaHeight - RULER)));
    let text = formatTime(Math.round(time));
    if (y > RULER) {
      if (pitch) text += ` (${NOTES[Math.min(pitchBands - 1, Math.floor(band * pitchBands))]})`;
      else {
        const hz = voice ? voiceSpectrumFrequency(band) : spectrumFrequency(band);
        text += ` (${(hz / 1000).toFixed(2)} kHz / ${noteName(hz)})`;
      }
    }
    if (line.hidden) line.hidden = tip.hidden = false;
    line.style.transform = `translate3d(${left + x}px, 0, 0)`;
    tip.style.translate = `${x}px`;
    if (tip.textContent !== text) tip.textContent = text;
  }
  function clearHover() {
    hoverPoint.current = undefined;
    window.cancelAnimationFrame(hoverFrame.current);
    hoverFrame.current = 0;
    paintHover();
  }
  useLayoutEffect(() => {
    paintHover();
    return () => {
      window.cancelAnimationFrame(hoverFrame.current);
      hoverFrame.current = 0;
    };
  }, [scroll, zoom, pitch, voice, plotAreaHeight, window]);
  const gainPosition = pitch ? gain : Math.log2(gain / AUDIO_GAIN_CENTER);
  const gainLabel = `${Number(gain.toPrecision(3))}×`;

  return (
    <>
      <section
        id={id}
        ref={spectrum}
        className={`ttml-spectrum${pitch ? " spotify-pitch" : ""}`}
        aria-label={liveCapture ? "Captured Spotify spectrogram" : pitch ? "Spotify pitch analysis" : "Spectrogram"}
        style={{ height }}
      >
        <div
          className="ttml-spectrum-resize"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the spectrogram"
          onPointerDown={resize}
        />
        <div className="ttml-spectrum-side">
          <div className="ttml-spectrum-scale" style={{ top: RULER }}>
            {pitch ? NOTES.map((note, index) => (
              <span key={note} style={{ bottom: `${(index + 0.5) / pitchBands * 100}%` }}>{note}</span>
            )) : (voice ? VOICE_FREQUENCY_LABELS : FREQUENCY_LABELS).map((hz) => (
              <span key={hz} style={{ bottom: `${(voice ? voiceSpectrumFrequencyPosition(hz) : spectrumFrequencyPosition(hz)) * 100}%` }}>{hz < 1000 ? hz : `${hz / 1000}k`}</span>
            ))}
          </div>
          <label className="ttml-spectrum-gain" title={`Gain ${gainLabel}`}>
            <input
              type="range"
              aria-label="Spectrogram gain"
              aria-valuetext={gainLabel}
              min={pitch ? 0.5 : -AUDIO_GAIN_EXPONENT}
              max={pitch ? 8 : AUDIO_GAIN_EXPONENT}
              step={pitch ? 0.5 : 0.1}
              value={gainPosition}
              onChange={(event) => {
                const position = event.currentTarget.valueAsNumber;
                setGain(pitch ? position : AUDIO_GAIN_CENTER * 2 ** position);
              }}
            />
            <output>{gainLabel}</output>
          </label>
        </div>
        <div
          ref={area}
          className="ttml-spectrum-main"
          onPointerMove={(event) => {
            if (rulerDrag.current || drag) return;
            hoverPoint.current = { x: event.clientX, y: event.clientY };
            if (hoverFrame.current) return;
            hoverFrame.current = window.requestAnimationFrame(() => {
              hoverFrame.current = 0;
              paintHover();
            });
          }}
          onPointerLeave={clearHover}
          onContextMenu={(event) => event.preventDefault()}
        >
          <canvas
            ref={ruler}
            className="ttml-spectrum-ruler"
            role="slider"
            aria-label="Spectrogram position"
            aria-valuemin={0}
            aria-valuemax={duration}
            aria-valuenow={0}
            onPointerDown={startRulerDrag}
            onPointerMove={moveRulerDrag}
            onPointerUp={finishRulerDrag}
            onPointerCancel={finishRulerDrag}
            onLostPointerCapture={finishRulerDrag}
          />
          <div className="ttml-spectrum-plot" onPointerDown={scrub}>
            <div
              ref={content}
              className="ttml-spectrum-content"
              style={{
                width: Math.ceil(span(zoom)),
                transform: `translate3d(${-target.current.scroll}px, 0, 0)`,
              }}
            >
              {visible.map((tile) => (
                <Tile
                  key={`${spectrumKey}:${tile.index}`}
                  data={tile.data}
                  columns={tile.columns}
                  rows={tile.rows}
                  left={Math.round(tile.index * tilePx)}
                  width={Math.round((tile.index + 1) * tilePx) - Math.round(tile.index * tilePx)}
                  table={table}
                  gain={gain}
                  revision={tile.revision}
                />
              ))}
              {visibleLines.map(({ line, lineIndex, span, chosen }) => (
                <div
                  key={lineIndex}
                  className={`ttml-spectrum-line${chosen ? " chosen" : ""}${line.background ? " background" : ""}`}
                  style={{
                    left: ms(span.start),
                    width: Math.max(1, ms(span.end) - ms(span.start)),
                  }}
                />
              ))}
              {segments.map((segment) => (
                <div
                  key={segment.key}
                  className={`ttml-spectrum-word ${segment.kind}${segment.whole ? " whole" : ""}${segment.chosen ? " chosen" : ""}${selectedKeys.has(segment.key) ? " selected" : ""}${segment.current ? " current" : ""}`}
                  style={
                    {
                      left: ms(segment.start),
                      width: Math.max(1, ms(segment.end) - ms(segment.start)),
                      "--lane": segment.lane,
                    } as React.CSSProperties
                  }
                  title={`${segment.text} ${formatTime(segment.start)} – ${formatTime(segment.end)}${segment.whole ? "" : "\nHold Shift while dragging to snap."}`}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    if (segment.whole || (!event.shiftKey && !event.ctrlKey && !event.metaKey)) onCursor(segment.at);
                    if (!segment.whole) grab(event, segment.at, "word");
                  }}
                  onClick={(event) => {
                    if (!segment.whole && !dragMoved.current) onPickWord(event, segment.at);
                  }}
                  onDoubleClick={(event) => {
                    if (!segment.whole && !dragMoved.current) onMergeWords(event, segment.at);
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onPlayUnit(segment.at);
                  }}
                >
                  <div className="ttml-spectrum-head">
                    {segment.roman && <small>{segment.roman}</small>}
                    <span>{segment.text}</span>
                  </div>
                  {!segment.whole && (
                    <>
                      <i
                        className="ttml-spectrum-edge start"
                        aria-label={`Move the start of ${segment.text}`}
                        onPointerDown={(event) =>
                          grab(event, segment.at, "start")
                        }
                      />
                      <i
                        className="ttml-spectrum-edge end"
                        aria-label={`Move the end of ${segment.text}`}
                        onPointerDown={(event) => grab(event, segment.at, "end")}
                      />
                    </>
                  )}
                </div>
              ))}
              <div
                ref={playhead}
                className="ttml-spectrum-playhead"
              />
              <div ref={hoverLine} className="ttml-spectrum-hover" hidden />
            </div>
            {drawnBeat && <canvas ref={beatLayer} className="ttml-spectrum-beats" aria-hidden="true" />}
            {!visible.length && (
              <p className="ttml-spectrum-empty">
                {liveCapture ? liveSpectrum.loading ? "Drawing the spectrogram..." : liveSpectrum.status === "live"
                  ? "Play Spotify to fill this part of the spectrogram." : "No saved audio analysis in this part of the song."
                  : failed === failureKey
                  ? pitch ? "Spotify pitch analysis is unavailable for this track. Open a local audio file for the spectrogram." : "Couldn’t draw the spectrogram."
                  : pitch ? "Loading Spotify pitch analysis…" : "Drawing the spectrogram…"}
              </p>
            )}
          </div>
          <div ref={rulerTip} className="ttml-spectrum-tip" aria-hidden="true" hidden />
          <div ref={hoverTip} className="ttml-spectrum-tip" aria-hidden="true" hidden />
        </div>
      </section>
      <div className="ttml-spectrum-footer" ref={footer}>
        {captureMessage && (
          <div className="ttml-spectrum-capture-status" data-status={liveSpectrum.status} role="status">
            {captureMessage}
          </div>
        )}
        <div ref={tools} className="ttml-spectrum-tools" role="group" aria-label="Spectrogram controls">
          <button type="button" className="ttml-spectrum-tool lyssna-editor-audio-picker" disabled={!onLoadAudio}
            aria-label="Load audio" title="Load audio" onClick={onLoadAudio}>
            <Headphones size={15} aria-hidden="true" /> <span>Load audio</span>
          </button>
          {showShare && <button className={`ttml-spectrum-tool lyssna-editor-audio-picker${liveSpectrum.status === "live" ? " on" : ""}`}
            type="button" disabled={liveSpectrum.status === "selecting"}
            aria-label={liveSpectrum.status === "live" ? "Stop sharing Spotify audio" : "Share Spotify audio"}
            title={liveSpectrum.status === "live" ? "Stop sharing Spotify audio" : "Share Spotify audio and save a recording on this device"}
            onClick={() => {
              if (liveSpectrum.status === "live") liveSpectrum.stop();
              else void liveSpectrum.start();
            }}>
            {liveSpectrum.status === "live" ? <Square size={15} aria-hidden="true" /> : <AudioLines size={15} aria-hidden="true" />} <span>{captureLabel}</span>
          </button>}
          <button
            type="button"
            className={`ttml-spectrum-tool lyssna-editor-audio-picker${everyLine ? " on" : ""}`}
            aria-pressed={everyLine}
            aria-label="Show every line"
            title={everyLine ? "Showing every line" : "Showing the chosen lines"}
            onClick={() => setEveryLine(!everyLine)}
          >
            {everyLine ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />} <span>Show every line</span>
          </button>
          <button
            type="button"
            className={`ttml-spectrum-tool lyssna-editor-audio-picker${follow ? " on" : ""}`}
            aria-pressed={follow}
            aria-label="Follow playback"
            title="Keep the playhead in view while playing"
            onClick={() => setFollow(!follow)}
          >
            <ArrowRightToLine size={15} aria-hidden="true" /> <span>Follow playback</span>
          </button>
          <button type="button" className={`ttml-spectrum-tool lyssna-editor-audio-picker${centered ? " on" : ""}`}
            disabled={!canCapture} aria-pressed={centered} aria-label="Center playhead"
            title="Keep the playhead in the center. Scroll to seek." onClick={() => setPinned(!pinned)}>
            <Crosshair size={15} aria-hidden="true" /> <span>Center playhead</span>
          </button>
          <button type="button" className={`ttml-spectrum-tool lyssna-editor-audio-picker${voice ? " on" : ""}`}
            disabled={!localAudio && !liveSpectrum.hasRecorded && liveSpectrum.status !== "live"} aria-pressed={voice} aria-label="Voice view"
            title={localAudio || liveSpectrum.hasRecorded || liveSpectrum.status === "live" ? "Bring out vocal frequencies" : "Load or record audio to use Voice view"}
            onClick={() => setVoice(!preferVoice)}><MicVocal size={15} aria-hidden="true" /> <span>Voice view</span></button>
          <BeatControls uri={uri} duration={duration} beat={beat} onBeat={onBeat} onPreview={setBeatPreview}
            playing={playing} here={canCapture} hasAudio={localAudio || liveSpectrum.hasRecorded} sharing={liveSpectrum.status !== "idle"}
            snap={snap} onSnap={timingAssistance.mode === "off" ? setManualSnap : undefined}
            divide={divide} onDivide={onDivide} ticking={ticking} onTick={setTicking} />
          <div className="ttml-spectrum-settings">
            <button
              ref={settingsButton}
              type="button"
              className={`ttml-spectrum-tool lyssna-editor-audio-picker${settings ? " on" : ""}`}
              aria-expanded={settings}
              aria-controls={settings ? colorsId : undefined}
              aria-label="Spectrogram colors"
              title="Spectrogram colors"
              onClick={() => setSettings(!settings)}
            >
              <Settings2 size={15} aria-hidden="true" /> <span>Colors</span>
            </button>
            {settings && (
              <div
                id={colorsId}
                ref={colorsPanel}
                className="ttml-spectrum-menu"
                role="dialog"
                aria-label="Spectrogram colors"
                popover="auto"
                onToggle={(event) => {
                  if (event.newState === "closed") setSettings(false);
                }}
              >
                <label className="ttml-palette-picker">
                  <strong>Color palette</strong>
                  <select value={palette} onChange={(event) => setPalette(event.currentTarget.value as Palette)}>
                    {PALETTES.map(each => <option key={each.id} value={each.id}>{each.name}</option>)}
                  </select>
                </label>
                <div className="ttml-palette-gradient" style={{ background: paletteRamp }} aria-hidden="true" />
                {palette === "custom" ? <>
                  <p>Position 0.0 is quietest and 1.0 is loudest.</p>
                  <div className="ttml-palette-stops">
                    {customStops.map((stop, index) => <div key={index} className="ttml-palette-stop">
                      <input type="color" aria-label={`Color stop ${index + 1}`} value={stop.color}
                        onChange={(event) => updateColorStop(index, { color: event.currentTarget.value })} />
                      <input type="range" min="0" max="1" step="0.005" aria-label={`Position of color stop ${index + 1}`}
                        value={stop.position} onChange={(event) => updateColorStop(index, { position: event.currentTarget.valueAsNumber })} />
                      <input key={stop.position} type="number" min="0" max="1" step="0.001"
                        aria-label={`Exact position of color stop ${index + 1}`} defaultValue={stop.position}
                        onBlur={(event) => {
                          const value = event.currentTarget.valueAsNumber;
                          const position = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : stop.position;
                          event.currentTarget.value = String(position);
                          updateColorStop(index, { position });
                        }}
                        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
                      <button className="ttml-remove-color-stop" type="button" disabled={customStops.length <= 2}
                        aria-label={`Remove color stop ${index + 1}`}
                        onClick={() => setCustomStops(customStops.filter((_, at) => at !== index))}>
                        <Trash2 size={14} /> Remove
                      </button>
                    </div>)}
                  </div>
                  <div className="ttml-palette-actions">
                    <button type="button" disabled={customStops.length >= MAX_STOPS} onClick={addColorStop}><Plus size={15} /> Add color stop</button>
                    <button type="button" onClick={() => setCustomStops(DEFAULT_STOPS)}>Reset</button>
                  </div>
                </> : <button type="button" onClick={() => {
                  setCustomStops(paletteStops(palette, customStops));
                  setPalette("custom");
                }}>Customize this palette</button>}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
});
