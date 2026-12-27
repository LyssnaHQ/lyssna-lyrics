import { isString } from "../value-types";
import { tryReadLocal, writeLocal } from "../local-storage";
import { MAX_BPM, MIN_BPM, type Beat } from "./beat-tempo";

type SpectrumView = { zoom: number; leftMs: number };
type TimingView = { beat?: Beat; spectrum?: SpectrumView };
const key = "lyssna.ttml-timing-view";
export const autoDetectBpmKey = "lyssna.ttml-auto-detect-bpm";
export const maximumBeatOffset = 3_600_000;

type Entry = [string, TimingView];
function isEntry(entry: unknown): entry is Entry {
  return Array.isArray(entry) && isString(entry[0]) && !!entry[1] && typeof entry[1] === "object";
}

function readEntries(raw: string | null): unknown[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch { /* The editor can open without saved preferences. */ }
  return [];
}

// Each save puts the active song first. If storage still matches byte for
// byte, parse just this song and reuse the trailing JSON on the next edit.
let last: { uri: string; raw: string; end: number } | undefined;

function loadView(uri: string, forSave = false) {
  const raw = tryReadLocal(key);
  if (last && last.uri === uri && last.raw === raw) {
    const [, saved]: Entry = JSON.parse(raw.slice(1, last.end));
    return { saved, tail: raw.slice(last.end) };
  }

  let saved: TimingView | undefined;
  const recent: Entry[] | undefined = forSave ? [] : undefined;
  for (const entry of readEntries(raw)) {
    if (!isEntry(entry)) continue;
    if (entry[0] === uri) saved ??= entry[1];
    else if (recent && recent.length < 199) recent.push(entry);
    if (saved && (!recent || recent.length === 199)) break;
  }
  return { saved, tail: recent?.length ? "," + JSON.stringify(recent).slice(1) : "]" };
}

export function readTimingView(uri: string): TimingView {
  const { saved } = loadView(uri);
  const beat = saved?.beat;
  const spectrum = saved?.spectrum;
  return {
    beat: beat && Number.isFinite(beat.bpm) && beat.bpm >= MIN_BPM && beat.bpm <= MAX_BPM &&
      Number.isFinite(beat.offsetMs) && Math.abs(beat.offsetMs) <= maximumBeatOffset ? beat : undefined,
    spectrum: spectrum && Number.isFinite(spectrum.zoom) && Number.isFinite(spectrum.leftMs) ? spectrum : undefined,
  };
}

export function saveTimingView(uri: string, patch: Partial<TimingView>) {
  try {
    const { saved, tail } = loadView(uri, true);
    const head = "[" + JSON.stringify([uri, { ...saved, ...patch }]);
    const raw = head + tail;
    writeLocal(key, raw);
    last = raw.length <= 65_536 ? { uri, raw, end: head.length } : undefined;
  } catch { /* The new value still applies in the open editor. */ }
}
