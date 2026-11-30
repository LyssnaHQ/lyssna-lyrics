import { downloadStoredFile } from "./creator/recording-export";

type Area = "creator" | "review";
export type DiagnosticFields = Record<string, string | number | boolean | null | undefined>;
type Entry = {
  sequence: number;
  time: string;
  area: Area;
  event: string;
  details: DiagnosticFields;
};

const limit = 300;
const entries: Record<Area, Entry[]> = { creator: [], review: [] };
const dropped = { creator: 0, review: 0 };
let sequence = 0;
let logging = false;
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

// Only pass fixed labels, flags and measurements. Keep raw keys, DOM text and identifiers out.
export function logDiagnostic(area: Area, event: string, details: DiagnosticFields = {}) {
  if (!logging) return;
  const buffer = entries[area];
  if (buffer.length === limit) {
    buffer.shift();
    dropped[area]++;
  }
  buffer.push({ sequence: ++sequence, time: new Date().toISOString(), area, event, details });
}

export function exportDiagnosticLog(view: Window, context: DiagnosticFields) {
  const exportedAt = new Date().toISOString();
  const agent = view.navigator.userAgent;
  const platform = /Windows/i.test(agent) ? "Windows" : /Macintosh/i.test(agent) ? "macOS"
    : /Linux/i.test(agent) ? "Linux" : "unknown";
  const file = {
    format: "lyssna-lyrics-diagnostics",
    version: 1,
    exportedAt,
    context: {
      ...context, platform, loggingEnabled: logging,
      spotify: agent.match(/Spotify\/([\d.]+)/i)?.[1],
      chromium: agent.match(/(?:Chrome|Chromium)\/([\d.]+)/i)?.[1],
      viewportWidth: view.innerWidth,
      viewportHeight: view.innerHeight,
      pixelRatio: view.devicePixelRatio,
    },
    dropped,
    events: [...entries.creator, ...entries.review].sort((a, b) => a.sequence - b.sequence),
  };
  downloadStoredFile(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }),
    `lyssna-diagnostics-${exportedAt.replace(/[:.]/g, "-")}`, "json");
}
