import { isBoolean, isString } from "./value-types";
import { removeLocal, readLocalJson, writeLocalJson } from "./local-storage";
import { winterOffset } from "./seasonal-clock";
import { createChangeListeners } from "./change-listeners";

type GimmickState = { fits: boolean; starts: string; ends: string; countdown_to?: string };
export type SongGimmicks = { winter?: GimmickState; new_year?: GimmickState };

function utcTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value) ? Date.parse(value + "Z") : NaN;
}

// Interpret calendar fields as local time, including the zone's offset on the
// event date. A fixed offset takes precedence, including an explicit UTC.
function wallTime(utc: number, offsetMinutes?: number) {
  if (!Number.isFinite(utc)) return NaN;
  const offset = offsetMinutes ?? winterOffset(utc);
  if (offset !== undefined) return utc - offset * 60_000;
  const date = new Date(utc);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(),
    date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()).getTime();
}

export function localGimmickTime(value: string, offsetMinutes?: number) {
  return wallTime(utcTime(value), offsetMinutes);
}

function gimmick(value: unknown): GimmickState | undefined {
  if (!value || typeof value !== "object") return;
  const { fits, starts, ends, countdown_to } = value as Partial<GimmickState>;
  if (!isBoolean(fits) || !isString(starts) || !isString(ends) ||
      !(utcTime(ends) > utcTime(starts))) return;
  return { fits, starts, ends, countdown_to: isString(countdown_to) && Number.isFinite(utcTime(countdown_to))
    ? countdown_to : undefined };
}

export function parseSongGimmicks(value: unknown): SongGimmicks | undefined {
  if (!value || typeof value !== "object") return;
  const raw = value as SongGimmicks;
  const winter = gimmick(raw.winter);
  const newYear = gimmick(raw.new_year);
  if (winter || newYear) return { winter, new_year: newYear };
}

const hour = 3_600_000;
// Keep the world schedule independent of the listener's time zone.
const anchors = new WeakMap<GimmickState, { utc: number; until: number }>();
export function countdownSpan(event: GimmickState | undefined, offsetMinutes?: number) {
  if (!event?.fits || !event.countdown_to) return;
  let anchor = anchors.get(event);
  if (!anchor) {
    anchor = { utc: utcTime(event.countdown_to), until: utcTime(event.ends) + 12 * hour };
    anchors.set(event, anchor);
  }
  const midnight = wallTime(anchor.utc, offsetMinutes);
  return { midnight, from: midnight - 24 * hour, until: anchor.until, utc: anchor.utc };
}

const calendarKey = "lyssna-seasonal-calendar";
const calendarChanges = createChangeListeners();
export const subscribeCalendar = calendarChanges.subscribe;
let known: SongGimmicks | null | undefined;

/** The last dates Lyssna gave, so a season starts on time without it. */
export function knownCalendar() {
  if (known === undefined) {
    known = null;
    try { known = parseSongGimmicks(readLocalJson(calendarKey)) ?? null; } catch { /* Session only. */ }
  }
  return known ?? undefined;
}

export function rememberCalendar(calendar: SongGimmicks | undefined) {
  // A successful empty response cancels events. Keep that distinct from
  // never having received dates so a later lyrics response cannot undo it.
  known = calendar ?? {};
  try {
    if (calendar) writeLocalJson(calendarKey, calendar);
    else removeLocal(calendarKey);
  } catch { /* Session only. */ }
  calendarChanges.notify();
}
