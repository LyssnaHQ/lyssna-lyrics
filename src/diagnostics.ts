import { downloadStoredFile } from "./creator/recording-export";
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
let logging = false;
const exportSamplers = new Set<() => void>();

export function registerDiagnosticSampler(sample: () => void) {
  exportSamplers.add(sample);
  return () => { exportSamplers.delete(sample); };
}

const subscribers = new Set<() => void>();

export const diagnosticLoggingEnabled = () => logging;

export function subscribeDiagnosticLogging(listener: () => void) {
  subscribers.add(listener);
  return () => { subscribers.delete(listener); };
}

export function setDiagnosticLogging(enabled: boolean) {
  if (logging === enabled) return;
  logging = enabled;
  subscribers.forEach(listener => listener());
}

function plainFields(fields: DiagnosticFields): DiagnosticFields {
  const result: DiagnosticFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === null || typeof value === "string" || typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))) result[key] = value;
  }
  return result;
}

// Only pass fixed labels, flags and measurements. Keep raw keys, DOM text and identifiers out.
export function logDiagnostic(area: Area, event: string, details: DiagnosticFields = {}) {
  if (!logging) return;
  const buffer = entries[area];
  if (buffer.length === limit) {
    buffer.shift();
    dropped[area]++;
  }
  buffer.push({ sequence: ++sequence, time: new Date().toISOString(), area, event, details: plainFields(details) });
}

export function logCreatorTiming(view: Window, event: string, details: DiagnosticFields) {
  if (!logging) return;
  const entry = { ...plainFields(details), timestampMs: view.performance.timeOrigin + view.performance.now() };
  logDiagnostic("creator", event, entry);
  // A local DevTools session can install this binding while collecting Windows audio timing.
  const sink = (view as Window & { __lyssnaCreatorTiming?: (entry: string) => void }).__lyssnaCreatorTiming;
  if (typeof sink === "function") {
    try { sink(JSON.stringify({ event, ...entry })); } catch { /* Keep timing independent of the collector. */ }
  }
}

export async function exportDiagnosticLog(view: Window, context: DiagnosticFields) {
  if (logging) {
    for (const sample of exportSamplers) {
      try { sample(); } catch { /* A closing lyric window must not prevent export. */ }
    }
  }
  const environment = await diagnosticEnvironment(view).catch(() => undefined);
  const exportedAt = new Date().toISOString();
  const file = {
    format: "lyssna-lyrics-diagnostics",
    version: 1,
    exportedAt,
    context: {
      ...plainFields(context), ...environment, loggingEnabled: logging,
    },
    dropped,
    events: Object.values(entries).flat().sort((a, b) => a.sequence - b.sequence),
  };
  downloadStoredFile(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
    `lyssna-diagnostics-${exportedAt.replace(/[:.]/g, "-")}`, "json");
}
