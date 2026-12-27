import { isBoolean, isString } from "./value-types";
import { removeLocal, readLocalJson, writeLocalJson } from "./local-storage";
type GimmickState = { fits: boolean; starts: string; ends: string; countdown_to?: string };
export type SongGimmicks = { winter?: GimmickState; new_year?: GimmickState };

export function localGimmickTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value) ? Date.parse(value) : NaN;
}

function gimmick(value: unknown): GimmickState | undefined {
  if (!value || typeof value !== "object") return;
  const { fits, starts, ends, countdown_to } = value as Partial<GimmickState>;
  if (!isBoolean(fits) || !isString(starts) || !isString(ends) ||
      !(localGimmickTime(ends) > localGimmickTime(starts))) return;
  return { fits, starts, ends, countdown_to: isString(countdown_to) && Number.isFinite(localGimmickTime(countdown_to))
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
type SeasonDates = Readonly<Pick<GimmickState, "starts" | "ends">>;

// Calendar refreshes replace the event. Only cache its global UTC window,
// since the listener's local time zone can change between renders.
const spans = new WeakMap<SeasonDates, { from: number; until: number }>();

/** When a season is on anywhere on Earth, from UTC+14 to UTC-12. */
export function seasonSpan(event: SeasonDates) {
  let span = spans.get(event);
  if (!span) {
    span = { from: Date.parse(event.starts + "Z") - 14 * hour, until: Date.parse(event.ends + "Z") + 12 * hour };
    spans.set(event, span);
  }
  return span;
}

const calendarKey = "lyssna-seasonal-calendar";
let known: SongGimmicks | undefined;

/** The last dates Lyssna gave, so a season starts on time without it. */
export function knownCalendar() {
  if (known) return known;
  try { known = parseSongGimmicks(readLocalJson(calendarKey)); } catch { /* The next answer brings them. */ }
  return known;
}

export function rememberCalendar(calendar: SongGimmicks | undefined) {
  known = calendar;
  try {
    if (calendar) writeLocalJson(calendarKey, calendar);
    else removeLocal(calendarKey);
  } catch { /* Session only. */ }
}
