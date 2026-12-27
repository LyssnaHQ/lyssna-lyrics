import { isString } from "../value-types";
import { readLocalJson, writeLocalJson } from "../local-storage";
import { MAX_BPM, MIN_BPM, type Beat } from "./beat-tempo";

type SpectrumView = { zoom: number; leftMs: number };
type TimingView = { beat?: Beat; spectrum?: SpectrumView };
const key = "lyssna.ttml-timing-view";
export const autoDetectBpmKey = "lyssna.ttml-auto-detect-bpm";
export const maximumBeatOffset = 3_600_000;

function readEntries(): [string, TimingView][] {
  try {
    const parsed: unknown = readLocalJson(key, []);
    if (Array.isArray(parsed)) return parsed.filter((entry): entry is [string, TimingView] =>
      Array.isArray(entry) && isString(entry[0]) && !!entry[1] && typeof entry[1] === "object");
  } catch { /* The editor can open without saved preferences. */ }
  return [];
}

export function readTimingView(uri: string): TimingView {
  const saved = readEntries().find(([id]) => id === uri)?.[1];
  const beat = saved?.beat;
  const spectrum = saved?.spectrum;
  return {
    beat: beat && Number.isFinite(beat.bpm) && beat.bpm >= MIN_BPM && beat.bpm <= MAX_BPM &&
      Number.isFinite(beat.offsetMs) && Math.abs(beat.offsetMs) <= maximumBeatOffset ? beat : undefined,
    spectrum: spectrum && Number.isFinite(spectrum.zoom) && Number.isFinite(spectrum.leftMs) ? spectrum : undefined,
  };
}

export function saveTimingView(uri: string, patch: Partial<TimingView>) {
  const entries = readEntries();
  const previous = entries.find(([id]) => id === uri)?.[1];
  const recent = entries.filter(([id]) => id !== uri).slice(0, 199);
  try { writeLocalJson(key, [[uri, { ...previous, ...patch }], ...recent]); }
  catch { /* The new value still applies in the open editor. */ }
}
