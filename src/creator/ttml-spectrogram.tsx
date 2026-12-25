import { creatorPreferenceChanged } from "./preference-event";
import { Dropdown } from "../dropdown";
import { diagnosticLoggingEnabled, logCreatorTiming } from "../diagnostics";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowRightToLine, Crosshair, Eye, EyeOff, MicVocal, Music2, SlidersHorizontal, Plus, Settings2, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import { IS_MAC, useCreatorEnvironment, useCreatorTick, type CreatorScrub } from "./environment";
import { useEnhancedPerformance } from "../enhancements/config";
import type { LanguageMode } from "../lyssna/language-mode";
import { pitchBands } from "./audio";
import type { Shortcut } from "./creator-shortcuts";
import { audioGainCenter as AUDIO_GAIN_CENTER, displayPalette, displayRows, frequencyAxis, paintSpectrum,
  pitchScaleKey, volumeScaleKey, validScale, type Scale } from "./spectrum-display";
import { gridStep, snapTime, type Beat } from "./beat-tempo";
import { useBeatMetronome } from "./beat-metronome";
import { BeatControls } from "./ttml-beat-controls";
import { CreatorAudioFooter } from "./ttml-bar";
import { readTimingView, saveTimingView } from "./ttml-timing-view";
import { assistSpectrumTiming, type TimingSpectrumTile } from "./spectrum-timing";
import type { TimingAssistance } from "./timing-assistance";
import { useLiveSpectrum } from "./live-spectrum";
import { useAnchoredPopover } from "../anchored-popover";
import { LIVE_TILE_MS } from "./spectrum-storage";
import { COLOR_STOPS_KEY, DEFAULT_STOPS, MAX_STOPS, PALETTES, PALETTE_KEY,
  paletteGradient, paletteStops, paletteTable, validColorStops, validPalette, type ColorStop, type Palette } from "./spectrum-palette";
import {
  type CreatorLine,
  type Cursor,
  formatTime,
  lineSpan,
  moveEdge,
  moveLineTiming,
  panUnit,
  timed,
} from "./ttml-creator-model";

const AUDIO_TILE_MS = 1250;
const FOLLOW_AFTER_MS = 5000;
const DETAIL = [256, 512, 1024, 2048];
const ROWS = 384;
const SPOTIFY_DETAIL = 512;
const AUDIO_GAIN_EXPONENT = 4;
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
type VocalLayout = { lane: number; kind: VocalKind; unitLanes?: number[]; rows: number };

/**
 * Header rows for each line's words: lead vocals share the top row, a lead
 * line whose words are sung over another's drops to the next free row, and
 * background words stack in start order below those leads. Only timed words
 * count toward overlap unless the line has no individual word timings.
 */
export function vocalLanes(
  lines: CreatorLine[],
  rowCount = Infinity,
): VocalLayout[] {
  const words = lines.map((line) => {
    const timed = line.units.flatMap((unit, index) =>
      unit.start !== undefined &&
      unit.end !== undefined &&
      unit.end > unit.start
        ? [{ start: unit.start, end: unit.end, index }]
        : [],
    );
    const span = timed.length ? null : lineSpan(line);
    return span && span.end > span.start ? [{ ...span, index: -1 }] : timed;
  });
  const clash = (a: number, b: number) =>
    words[a].some((one) =>
      words[b].some((two) => one.start < two.end && two.start < one.end),
    );
  const lanes = lines.map<VocalLayout>(() => ({ lane: 0, kind: "main", rows: 1 }));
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
    lanes[index] = { lane, kind: lane ? "overlap" : "main", rows: 1 };
  }
  const backing = order(true).flatMap(index => {
    const under = leads
      .filter((other) => clash(index, other))
      .reduce((deepest, other) => Math.max(deepest, lanes[other].lane), 0);
    lanes[index] = { lane: under + 1, kind: "background", unitLanes: [], rows: 1 };
    return words[index].map(word => ({ ...word, line: index }));
  }).sort((a, b) => a.start - b.start || a.line - b.line || a.index - b.index);
  // Work across the entire song so scrolling past an older word's start
  // doesn't move the newer word out from under the pointer.
  const active = new Map<number, number>();
  for (const word of backing) {
    const row = lanes[word.line];
    let lane = row.lane;
    for (const [occupied, end] of active) {
      if (end <= word.start) active.delete(occupied);
      else lane = Math.max(lane, occupied + 1);
    }
    // Long chains of partial overlaps can leave free rows above the last
    // word. Reuse one before pushing a label outside a short spectrogram.
    if (lane >= rowCount) {
      lane = row.lane;
      while (active.has(lane)) lane++;
    }
    active.set(lane, word.end);
    if (word.index < 0) row.lane = lane;
    else (row.unitLanes ??= [])[word.index] = lane;
  }
  // Size each overlapping passage independently. Keep the whole vocal line
  // at the same height even when its first or last word scrolls off screen.
  const spans = words.flatMap((timed, index) => timed.length ? [{
    index,
    start: Math.min(...timed.map(word => word.start)),
    end: Math.max(...timed.map(word => word.end)),
  }] : []).sort((a, b) => a.start - b.start);
  for (let first = 0; first < spans.length;) {
    let end = spans[first].end;
    let next = first;
    const occupied = new Set<number>();
    while (next < spans.length && spans[next].start < end) {
      const span = spans[next++];
      end = Math.max(end, span.end);
      const layout = lanes[span.index];
      if (layout.unitLanes?.length) layout.unitLanes.forEach(lane => occupied.add(lane));
      else occupied.add(layout.lane);
    }
    const order = [...occupied].sort((a, b) => a - b);
    for (; first < next; first++) {
      const layout = lanes[spans[first].index];
      layout.rows = order.length;
      layout.lane = Math.max(0, order.indexOf(layout.lane));
      if (layout.unitLanes) layout.unitLanes = layout.unitLanes.map(lane => order.indexOf(lane));
    }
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
    creatorPreferenceChanged();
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
  colors,
  pitchScale,
  voice,
  revision,
}: {
  data: Uint16Array;
  columns: number;
  rows: number;
  left: number;
  width: number;
  colors: Uint32Array;
  pitchScale?: Scale;
  voice: boolean;
  revision?: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const mapping = useMemo(() => pitchScale && displayRows(rows, voice, pitchScale), [rows, voice, pitchScale]);
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    const image = context.createImageData(columns, rows);
    const pixels = new Uint32Array(image.data.buffer);
    paintSpectrum(pixels, data, columns, colors, mapping);
    context.putImageData(image, 0, 0);
  }, [data, columns, rows, colors, mapping, revision]);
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
  whole: boolean;
  edge: "start" | "end" | "move";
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
  wordRgb,
  romanizationMode,
  displayedReadings,
  cursor,
  picked,
  selectedWords,
  onSeek,
  onTimelineSelect,
  onLines,
  onCursor,
  onPickWord,
  onMergeWords,
  onPlayFrom,
  onWordContextMenu,
  transport,
  canCapture,
  showShortcut,
}: {
  showShortcut: (id: Shortcut) => boolean;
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
  wordRgb: (line: number, singer?: string) => string | undefined;
  romanizationMode: LanguageMode;
  displayedReadings?: string[][];
  cursor: Cursor;
  picked: ReadonlySet<number>;
  selectedWords: readonly Cursor[];
  onSeek: (ms: number) => void;
  onTimelineSelect: () => void;
  onLines: (lines: CreatorLine[]) => void;
  onCursor: (at: Cursor) => void;
  onPickWord: (event: React.MouseEvent, at: Cursor) => boolean;
  onMergeWords: (event: React.MouseEvent, at: Cursor) => boolean;
  onPlayFrom: (ms: number) => void;
  onWordContextMenu: (event: React.MouseEvent, at: Cursor) => void;
  transport?: HTMLElement;
  canCapture: boolean;
}) {
  const { view: window, editorScale, read, seekRevision, spectrogram, spectrumKey: audioKey, spectrumAudioUri, beginScrub } = useCreatorEnvironment();
  // Match the ruler and seek coordinates. Tap calibration only affects lyric timing.
  const displayPosition = (raw: number) => Math.max(0, Math.min(duration, raw + offset));
  const enhancePerformance = useEnhancedPerformance();
  const localAudio = spectrumAudioUri === uri;
  const [preferVoice, setVoice] = useStored("lyssna.ttml-spectrum-voice", true, isBoolean);
  const liveSpectrum = useLiveSpectrum(uri, !localAudio && preferVoice);
  const liveCapture = !localAudio && (liveSpectrum.hasSaved || liveSpectrum.status === "live");
  const pitch = !localAudio && !liveCapture;
  const voice = localAudio ? preferVoice : liveSpectrum.voice;
  const [pitchScale, setPitchScale] = useStored<Scale>(pitchScaleKey, "log", validScale);
  const [volumeScale, setVolumeScale] = useStored<Scale>(volumeScaleKey, "log", validScale);
  const axis = useMemo(() => frequencyAxis(voice, pitchScale), [voice, pitchScale]);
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
  const painted = useRef<{ x: number; readout: number; position: number; time: number; revision: number }>(undefined);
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
  const queueViewportSave = () => {
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(rememberViewport, 350);
  };
  const zoomViewport = (scale: number, clientX?: number) => {
    const box = area.current?.getBoundingClientRect();
    if (!box) return;
    const goal = target.current;
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, goal.zoom * scale));
    if (next === goal.zoom) return;
    const x = live.current.centered || clientX === undefined
      ? box.width / (2 * editorScale) : Math.max(0, Math.min(box.width, clientX - box.left)) / editorScale;
    browsed.current = performance.now();
    updateViewport(next, (goal.scroll + x) * next / goal.zoom - x);
    queueViewportSave();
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
      const zooming = event.ctrlKey || (IS_MAC && event.metaKey);
      if (!zooming && !event.composedPath().includes(element)) return;
      event.preventDefault();
      if (zooming) {
        // Keep the gesture local so it doesn't reach Spotify's window zoom handler.
        event.stopPropagation();
        const delta = event.deltaY;
        if (!delta) return;
        const scale = IS_MAC && event.deltaMode === 0
          ? Math.min(1.15, Math.max(0.85, Math.exp(-delta / 100)))
          : delta < 0 ? 1.15 : 0.85;
        zoomViewport(scale, event.clientX);
        return;
      }
      browsed.current = performance.now();
      const goal = target.current;
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1 / editorScale;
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
      queueViewportSave();
    };
    panel.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => {
      observer.disconnect();
      panel.removeEventListener("wheel", wheel, true);
      window.clearTimeout(panTimer.current);
      window.clearTimeout(saveTimer.current);
      rememberViewport();
    };
  }, [editorScale]);

  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!width) return;
    const { zoom, scroll } = target.current;
    const x = displayPosition(read()) * zoom / 1000;
    const opening = canCapture && !placed.current;
    if (opening) placed.current = true;
    const outside = x < scroll || x > scroll + width - 24;
    const left = centered ? x - width / 2 : opening && outside ? x - width * 0.1 : scroll;
    updateViewport(zoom, left);
  }, [canCapture, centered, width, duration, read, offset]);

  const last = useRef<{ shown: number; revision: number }>(undefined);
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
    const time = window.performance.now();
    const revision = seekRevision();
    if (previous && previous.revision === revision && !rulerDrag.current &&
        Math.abs(position - previous.position) > 100 && diagnosticLoggingEnabled()) {
      logCreatorTiming(window, "spectrogram-step", {
        previousMs: previous.position, positionMs: position, elapsedMs: time - previous.time,
        playing, seekRevision: revision,
      });
    }
    painted.current = { x, readout, position, time, revision };
  };
  useCreatorTick(playing, true, raw => {
    const shown = rulerDrag.current?.position ?? displayPosition(raw);
    if (centered && width && !drag && !rulerDrag.current && panTimer.current === undefined) {
      const nextZoom = target.current.zoom;
      const left = clampScroll(shown * nextZoom / 1000 - width / 2, nextZoom);
      if (Math.abs(left - target.current.scroll) >= 0.25) updateViewport(nextZoom, left, true);
    }
    paintPosition(shown);
    if (centered && hoverPoint.current) paintHover();
    const revision = seekRevision();
    const previous = last.current;
    const jumped = previous && (revision !== previous.revision || Math.abs(shown - previous.shown) > 1000);
    last.current = { shown, revision };
    if (!width || !canCapture || drag || rulerDrag.current || centered) return;
    const x = (shown / 1000) * target.current.zoom;
    const view = target.current.scroll;
    const outside = x < view || x > view + width - 24;
    const resting = performance.now() - browsed.current >= FOLLOW_AFTER_MS;
    if (outside && (jumped || (follow && playing && resting)))
      updateViewport(target.current.zoom, x - width * 0.1);
  }, 0);

  const tileMs = localAudio ? AUDIO_TILE_MS : LIVE_TILE_MS;
  const tilePx = (tileMs / 1000) * zoom;
  const pixelRatio = window.devicePixelRatio * editorScale;
  // FFT window length sets the actual time resolution. Cap the sampling
  // density so extreme zoom does not recalculate near-identical columns.
  const detail = pitch ? SPOTIFY_DETAIL : voice ? Math.min(512, DETAIL.find(columns => columns >= tilePx * pixelRatio) ?? 512)
    : DETAIL.find(columns => columns >= tilePx * pixelRatio) ?? DETAIL.at(-1)!;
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
  const colors = useMemo(() => displayPalette(table, gain, pitch ? "linear" : volumeScale),
    [table, gain, pitch, volumeScale]);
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
    const scale = pixelRatio;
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
  }, [zoom, width, duration, window, enhancePerformance, pixelRatio]);

  useLayoutEffect(() => {
    const canvas = beatLayer.current;
    const context = canvas?.getContext("2d");
    const height = Math.max(0, plotAreaHeight - RULER);
    if (!canvas || !context || !width || !height || !drawnBeat) return;
    const scale = pixelRatio;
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
  }, [divide, drawnBeat, duration, offset, plotAreaHeight, width, window, zoom, pixelRatio]);

  useLayoutEffect(() => {
    paintPosition(rulerDrag.current?.position ?? displayPosition(read()));
  }, [centered, zoom, offset, duration, read, width]);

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
    const x = Math.max(0, Math.min(box.width, clientX - box.left)) / editorScale;
    const position = target.current;
    return Math.max(0, Math.min(duration, ((position.scroll + x) / position.zoom) * 1000));
  };
  const scrub = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const up = (done: PointerEvent) => {
      window.removeEventListener("pointerup", up);
      const position = timeAt(done.clientX) - offset;
      onTimelineSelect();
      onSeek(position);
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
    if (position !== undefined) onTimelineSelect();
    if (active.audio) active.audio.finish(position);
    else if (position !== undefined) onSeek(position);
  };

  const grab = (event: React.PointerEvent, { at, whole, start, end }: Pick<Drag, "at" | "whole"> & {
    start: number; end: number;
  }, edge: Drag["edge"]) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const from = edge === "end" ? end : start;
    clearHover();
    dragMoved.current = false;
    setDrag({ at, whole, edge, from, x: event.clientX, pointerId: event.pointerId });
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
      let time = drag.from + ((x - drag.x) / editorScale / zoom) * 1000;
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
      if (drag.whole) return moveLineTiming(lines, drag.at.line, drag.edge, time, duration);
      // Alt drags the word or edge free of the syllable touching it.
      return drag.edge === "move" ? panUnit(lines, drag.at, time, detach) : moveEdge(lines, drag.at, drag.edge, time, detach);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      if (!dragMoved.current && Math.abs(event.clientX - drag.x) < 3) return;
      dragMoved.current = true;
      lastX = event.clientX;
      setPreview(edit(lastX, !event.shiftKey, event.altKey));
    };
    const changeSnap = (event: KeyboardEvent) => {
      if (event.key === "Shift" && dragMoved.current && !event.repeat)
        setPreview(edit(lastX, !event.shiftKey, event.altKey));
    };
    const finish = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      if (event.type === "pointerup" && dragMoved.current) {
        const { lines, onLines } = dragging.current;
        const next = edit(event.clientX, !event.shiftKey, event.altKey);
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
  }, [drag, editorScale]);

  const shownLines = preview ?? lines;
  const ms = (time: number) => (time / 1000) * zoom;
  const viewportBuffer = centered ? 56 : 0;
  const fromMs = ((scroll - viewportBuffer) / zoom) * 1000;
  const toMs = ((scroll + width + viewportBuffer) / zoom) * 1000;
  const selectedKeys = useMemo(() => new Set(selectedWords.map(({ line, unit }) => `${line}:${unit}`)), [selectedWords]);
  const hasReadings = useMemo(() => romanizationMode !== "replace" && (
    shownLines.some(line => line.romanization || (romanizationMode === "off" && line.units.some(unit => unit.roman))) ||
    displayedReadings?.some(line => line?.some(Boolean))
  ), [shownLines, romanizationMode, displayedReadings]);
  const plotHeight = plotAreaHeight - RULER;
  const rowCount = Math.floor(plotHeight / (hasReadings ? 40 : 26));
  const lanes = useMemo(() => vocalLanes(shownLines, rowCount), [shownLines, rowCount]);
  const spans = useMemo(() => shownLines.map(line => lineSpan(line)), [shownLines]);
  const visibleLines = shownLines.flatMap((line, lineIndex) => {
    const chosen = lineIndex === cursor.line || picked.has(lineIndex);
    const span = everyLine || chosen ? spans[lineIndex] : null;
    return span && span.end >= fromMs && span.start <= toMs
      ? [{ line, lineIndex, span, chosen, rgb: line.background ? undefined : wordRgb(lineIndex) }]
      : [];
  });
  const segments = visibleLines.flatMap(({ line, lineIndex, span, chosen, rgb }) => {
    const readings = displayedReadings?.[lineIndex];
    // Line-synced lyrics only time the line, so it shows as one block.
    if (!line.units.some(timed)) {
      const text = line.units.map((unit, index) => (index && !unit.joined ? " " : "") + unit.text).join("");
      const roman = line.romanization || (readings?.some(Boolean) ? line.units.map((unit, index) =>
        (index && !unit.joined ? " " : "") + (readings[index] || unit.text)).join("") : undefined);
      return span.end > span.start
        ? [
            {
              key: `${lineIndex}:line`,
              rgb,
              ...lanes[lineIndex],
              at: { line: lineIndex, unit: 0 },
              text: romanizationMode === "replace" ? roman || text : text,
              start: span.start,
              end: span.end,
              roman: romanizationMode === "replace" ? undefined : roman,
              chosen,
              current: lineIndex === cursor.line,
              whole: true,
            },
          ]
        : [];
    }
    return line.units.flatMap((unit, unitIndex) =>
      unit.start === undefined ||
      unit.end === undefined ||
      unit.end < fromMs ||
      unit.start > toMs
        ? []
        : [
            {
              key: `${lineIndex}:${unitIndex}`,
              rgb: !line.background && unit.sungBy ? wordRgb(lineIndex, unit.sungBy) : rgb,
              ...lanes[lineIndex],
              lane: lanes[lineIndex].unitLanes?.[unitIndex] ?? lanes[lineIndex].lane,
              at: { line: lineIndex, unit: unitIndex },
              text: romanizationMode === "replace" ? readings?.[unitIndex] || unit.text : unit.text,
              start: unit.start,
              end: unit.end,
              roman: romanizationMode === "off" ? unit.roman : romanizationMode === "inline" ? readings?.[unitIndex] : undefined,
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
        Math.max(120, Math.min(560, startHeight + (startY - moved.clientY) / editorScale)),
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
    const x = (point.x - box.left) / editorScale;
    const y = (point.y - box.top) / editorScale;
    const left = target.current.scroll;
    const time = ((left + x) / zoom) * 1000;
    const band = Math.max(0, Math.min(1, 1 - (y - RULER) / Math.max(1, plotAreaHeight - RULER)));
    let text = formatTime(Math.round(time));
    if (y > RULER) {
      if (pitch) text += ` (${NOTES[Math.min(pitchBands - 1, Math.floor(band * pitchBands))]})`;
      else {
        const hz = axis.frequency(band);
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
  }, [scroll, zoom, pitch, axis, plotAreaHeight, window, editorScale]);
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
            )) : axis.ticks(plotAreaHeight - RULER).map((hz) => (
              <span key={hz} style={{ bottom: `${axis.position(hz) * 100}%` }}>{hz < 1000 ? hz : `${hz / 1000}k`}</span>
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
          onContextMenu={(event) => {
            event.preventDefault();
            if (canCapture && (event.button === 2 || (IS_MAC && event.ctrlKey))) {
              onPlayFrom(timeAt(event.clientX) - offset);
            }
          }}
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
                  colors={colors}
                  pitchScale={pitch ? undefined : pitchScale}
                  voice={voice}
                  revision={tile.revision}
                />
              ))}
              {visibleLines.map(({ line, lineIndex, span, chosen, rgb }) => (
                <div
                  key={lineIndex}
                  className={`ttml-spectrum-line${chosen ? " chosen" : ""}${line.background ? " background" : ""}`}
                  style={{
                    left: ms(span.start),
                    width: Math.max(1, ms(span.end) - ms(span.start)),
                    "--ttml-spectrum-voice": rgb,
                  } as React.CSSProperties}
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
                      "--ttml-spectrum-voice": segment.rgb,
                      top: `${100 * segment.lane / segment.rows}%`,
                    } as React.CSSProperties
                  }
                  title={`${segment.text} ${formatTime(segment.start)} – ${formatTime(segment.end)}\nHold Shift while dragging to move freely.`}
                  onPointerDown={(event) => {
                    event.stopPropagation();
                    if (segment.whole || (!event.shiftKey && !event.ctrlKey && !event.metaKey)) onCursor(segment.at);
                    grab(event, segment, "move");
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
                    onWordContextMenu(event, segment.at);
                  }}
                >
                  <div className="ttml-spectrum-head">
                    {segment.rows * 40 <= plotHeight && romanizationMode === "off" && segment.roman && <small dir="auto">{segment.roman}</small>}
                    <span dir="auto">{segment.text}</span>
                    {segment.rows * 40 <= plotHeight && romanizationMode === "inline" && segment.roman && <small dir="auto">{segment.roman}</small>}
                  </div>
                  <i
                    className="ttml-spectrum-edge start"
                    aria-label={`Move the start of ${segment.text}`}
                    onPointerDown={(event) => grab(event, segment, "start")}
                  />
                  <i
                    className="ttml-spectrum-edge end"
                    aria-label={`Move the end of ${segment.text}`}
                    onPointerDown={(event) => grab(event, segment, "end")}
                  />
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
      <CreatorAudioFooter showShortcut={showShortcut} uri={canCapture && duration > 0 ? uri : undefined} canLoadAudio={canCapture} transport={transport}>
          {showShortcut("zoomOut") && <button type="button" className="ttml-spectrum-tool lyssna-editor-audio-picker"
            disabled={zoom <= MIN_ZOOM} aria-label="Zoom out of the spectrogram" title="Zoom out"
            onClick={() => zoomViewport(1 / 1.25)}>
            <ZoomOut size={15} aria-hidden="true" /> <span>Zoom out</span>
          </button>}
          {showShortcut("zoomIn") && <button type="button" className="ttml-spectrum-tool lyssna-editor-audio-picker"
            disabled={zoom >= MAX_ZOOM} aria-label="Zoom in on the spectrogram" title="Zoom in"
            onClick={() => zoomViewport(1.25)}>
            <ZoomIn size={15} aria-hidden="true" /> <span>Zoom in</span>
          </button>}
          {showShortcut("everyLine") && <button
            type="button"
            className={`ttml-spectrum-tool lyssna-editor-audio-picker${everyLine ? " on" : ""}`}
            aria-pressed={everyLine}
            aria-label="Show every line"
            title={everyLine ? "Showing every line" : "Showing the chosen lines"}
            onClick={() => setEveryLine(!everyLine)}
          >
            {everyLine ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />} <span>Show every line</span>
          </button>}
          {showShortcut("follow") && <button
            type="button"
            className={`ttml-spectrum-tool lyssna-editor-audio-picker${follow ? " on" : ""}`}
            aria-pressed={follow}
            aria-label="Follow playback"
            title="Keep the playhead in view while playing"
            onClick={() => setFollow(!follow)}
          >
            <ArrowRightToLine size={15} aria-hidden="true" /> <span>Follow playback</span>
          </button>}
          {showShortcut("center") && <button type="button" className={`ttml-spectrum-tool lyssna-editor-audio-picker${centered ? " on" : ""}`}
            disabled={!canCapture} aria-pressed={centered} aria-label="Center playhead"
            title="Keep the playhead in the center. Scroll to seek." onClick={() => setPinned(!pinned)}>
            <Crosshair size={15} aria-hidden="true" /> <span>Center playhead</span>
          </button>}
          {showShortcut("voice") && <button type="button" className={`ttml-spectrum-tool lyssna-editor-audio-picker${voice ? " on" : ""}`}
            disabled={!localAudio && !liveSpectrum.hasRecorded && liveSpectrum.status !== "live"} aria-pressed={voice} aria-label="Voice view"
            title={localAudio || liveSpectrum.hasRecorded || liveSpectrum.status === "live" ? "Bring out vocal frequencies" : "Load or record audio to use Voice view"}
            onClick={() => setVoice(!preferVoice)}><MicVocal size={15} aria-hidden="true" /> <span>Voice view</span></button>}
          {showShortcut("logPitch") && <button type="button" className="ttml-spectrum-tool lyssna-editor-audio-picker"
            disabled={pitch} aria-pressed={!pitch && pitchScale === "log"} aria-label="Log pitch"
            title={pitch ? "Load or record audio to change the pitch scale" : "Space octaves evenly on the frequency axis"}
            onClick={() => setPitchScale(pitchScale === "log" ? "linear" : "log")}>
            <Music2 size={15} aria-hidden="true" /> <span>Log pitch</span>
          </button>}
          {showShortcut("logVolume") && <button type="button" className="ttml-spectrum-tool lyssna-editor-audio-picker"
            disabled={pitch} aria-pressed={!pitch && volumeScale === "log"} aria-label="Log volume"
            title={pitch ? "Load or record audio to change the volume scale" : "Show intensity on a decibel scale"}
            onClick={() => setVolumeScale(volumeScale === "log" ? "linear" : "log")}>
            <SlidersHorizontal size={15} aria-hidden="true" /> <span>Log volume</span>
          </button>}
          {showShortcut("beat") && <BeatControls uri={uri} duration={duration} beat={beat} onBeat={onBeat} onPreview={setBeatPreview}
            playing={playing} here={canCapture} hasAudio={localAudio || liveSpectrum.hasRecorded} sharing={liveSpectrum.status !== "idle"}
            snap={snap} onSnap={timingAssistance.mode === "off" ? setManualSnap : undefined}
            divide={divide} onDivide={onDivide} ticking={ticking} onTick={setTicking} />}
          {showShortcut("colors") && <div className="ttml-spectrum-settings">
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
                  <Dropdown aria-label="Color palette" value={palette} onChange={choice => setPalette(choice as Palette)}>
                    {PALETTES.map(each => <option key={each.id} value={each.id}>{each.name}</option>)}
                  </Dropdown>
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
          </div>}
      </CreatorAudioFooter>
    </>
  );
});
