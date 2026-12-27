import { isBoolean, isNumber, isString } from "./value-types";
import { ignoreFailure } from "./ignore-failure";
import { createChangeListeners } from "./change-listeners";
import { downloadStoredFile } from "./download";
import { diagnosticEnvironment } from "./diagnostic-environment";

type Area = "creator" | "review" | "dj" | "api" | "lyrics";
export type DiagnosticFields = Record<string, string | number | boolean | null | undefined>;
type Entry = {
  sequence: number;
  time: string;
  area: Area;
  event: string;
  details: DiagnosticFields;
};

const limit = 300;
const entries: Record<Area, Entry[]> = { creator: [], review: [], dj: [], api: [], lyrics: [] };
const dropped: Record<Area, number> = { creator: 0, review: 0, dj: 0, api: 0, lyrics: 0 };
let sequence = 0;
// Live bindings let optional calls skip building diagnostics and reading
// host state when disabled, including in the standalone lyric companion.
export let logDiagnostic: typeof recordDiagnostic | undefined;
export let logCreatorTiming: typeof recordCreatorTiming | undefined;
const exportSamplers = new Set<() => void>();

export function registerDiagnosticSampler(sample: () => void) {
  exportSamplers.add(sample);
  return () => { exportSamplers.delete(sample); };
}

const subscribers = createChangeListeners();

export const diagnosticLoggingEnabled = () => !!logDiagnostic;

export const subscribeDiagnosticLogging = subscribers.subscribe;

export function setDiagnosticLogging(enabled: boolean) {
  if (diagnosticLoggingEnabled() === enabled) return;
  logDiagnostic = enabled ? recordDiagnostic : undefined;
  logCreatorTiming = enabled ? recordCreatorTiming : undefined;
  subscribers.notify();
}

function plainFields(fields: DiagnosticFields): DiagnosticFields {
  const result: DiagnosticFields = {};
  for (const key in fields) {
    if (!Object.hasOwn(fields, key)) continue;
    const value = fields[key];
    if (value === null || isString(value) || isBoolean(value) ||
      (isNumber(value) && Number.isFinite(value))) result[key] = value;
  }
  return result;
}

// Only pass fixed labels, flags and measurements. Keep raw keys, DOM text and identifiers out.
function recordDiagnostic(area: Area, event: string, details: DiagnosticFields = {}) {
  appendDiagnostic(area, event, plainFields(details));
}

function appendDiagnostic(area: Area, event: string, details: DiagnosticFields) {
  const buffer = entries[area];
  const entry = { sequence: ++sequence, time: new Date().toISOString(), area, event, details };
  // Exports sort by sequence, so overwriting the oldest slot is sufficient.
  if (buffer.length < limit) buffer.push(entry);
  else buffer[dropped[area]++ % limit] = entry;
}

function recordCreatorTiming(view: Window, event: string, details: DiagnosticFields) {
  const entry = plainFields(details);
  entry.timestampMs = view.performance.timeOrigin + view.performance.now();
  appendDiagnostic("creator", event, Number.isFinite(entry.timestampMs) ? entry : plainFields(entry));
  // A local DevTools session can install this binding while collecting Windows audio timing.
  const sink = (view as Window & { __lyssnaCreatorTiming?: (entry: string) => void }).__lyssnaCreatorTiming;
  if (typeof sink === "function") {
    try { sink(JSON.stringify({ event, ...entry })); } catch { /* Keep timing independent of the collector. */ }
  }
}

export async function exportDiagnosticLog(view: Window, context: DiagnosticFields) {
  if (logDiagnostic) {
    for (const sample of exportSamplers) {
      try { sample(); } catch { /* A closing lyric window must not prevent export. */ }
    }
  }
  const environment = await diagnosticEnvironment(view).catch(ignoreFailure);
  const exportedAt = new Date().toISOString();
  const file = {
    format: "lyssna-lyrics-diagnostics",
    version: 1,
    exportedAt,
    context: {
      ...plainFields(context), ...environment, loggingEnabled: diagnosticLoggingEnabled(),
    },
    dropped,
    events: Object.values(entries).flat().sort((a, b) => a.sequence - b.sequence),
  };
  downloadStoredFile(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
    `lyssna-diagnostics-${exportedAt.replace(/[:.]/g, "-")}`, "json");
}
