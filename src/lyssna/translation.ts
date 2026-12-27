import { isString } from "../value-types";
import { ignoreFailure } from "../ignore-failure";
import { setBounded } from "../bounded-cache";
const endpoint = "https://translate.googleapis.com/translate_a/single";
const cache = new Map<string, { expires: number; request: Promise<Map<string, string>> }>();
let retryAt = 0;

// Leave single ASCII spaces alone. Collapse runs and other whitespace.
export const lineText = (text: string) => text.replace(/\s{2,}|[^\S ]/gu, " ").trim();

/** Keep the first occurrence of each untranslated line, in request order. */
export function missingTranslations<T extends { translation?: string }>(
  lines: readonly T[],
  textOf: (line: T) => string,
  submitted?: ReadonlySet<string>,
  limit = Infinity,
) {
  const missing = new Set<string>();
  for (const line of lines) {
    if (line.translation?.trim()) continue;
    const text = lineText(textOf(line));
    if (text.length > 500 || (submitted && !submitted.has(text)) || !/\p{L}/u.test(text)) continue;
    missing.add(text);
    if (missing.size >= limit) break;
  }
  return [...missing];
}

async function translateBatch(lines: string[], url: URL) {
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8_000) });
  if (response.status === 429 || response.status >= 500) retryAt = Date.now() + 60_000;
  if (!response.ok) throw new Error("Lyric translation unavailable");
  const result: unknown = await response.json();
  const parts: unknown = Array.isArray(result) ? result[0] : undefined;
  if (!Array.isArray(parts)) return [];
  const joined = (column: 0 | 1) => parts.map(part => Array.isArray(part) && isString(part[column]) ? part[column] : "")
    .join("").trim().split(/\r?\n/).map(lineText);
  const originals = joined(1);
  if (originals.length !== lines.length || originals.some((line, index) => line !== lines[index])) return [];
  return joined(0);
}

async function translate(lines: string[], language: string) {
  const translated = new Map<string, string>();
  const params = new URLSearchParams({ client: "gtx", sl: "auto", tl: language, dt: "t" });
  for (const text of lines) params.append("q", text);
  // Split between parameters only. Literal "&q=" inside a line is already escaped.
  const encoded = params.toString().split("&q=");
  const prefix = endpoint + "?" + encoded.shift() + "&q=";
  for (let start = 0; start < lines.length && Date.now() >= retryAt;) {
    // Keep the original per-line budget including "q=". Newlines encode as %0A.
    let end = start + 1;
    let size = encoded[start].length + 2;
    while (end < lines.length && (size += encoded[end].length + 2) <= 6_000) end++;
    const batch = lines.slice(start, end);
    const url = new URL(prefix + encoded.slice(start, end).join("%0A"));
    start = end;
    const result = await translateBatch(batch, url).catch(ignoreFailure);
    if (!result) break;
    if (result.length !== batch.length) continue;
    batch.forEach((line, index) => {
      const reading = result[index];
      if (reading && reading.toLowerCase() !== line.toLowerCase()) translated.set(line, reading);
    });
  }
  return translated;
}

export function readTranslation(lines: string[], language: string) {
  const key = JSON.stringify([language, lines]);
  const saved = cache.get(key);
  if (saved && saved.expires > Date.now()) return saved.request;
  const entry = { expires: Infinity, request: translate(lines, language).then(result => {
    entry.expires = Date.now() + (result.size ? 30 * 60_000 : 60_000);
    return result;
  }) };
  return setBounded(cache, key, entry, 32).request;
}
