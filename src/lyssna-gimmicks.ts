import { removeLocal, readLocalJson, writeLocalJson } from "./local-storage";
type GimmickState = { fits: boolean; starts: string; ends: string; countdown_to?: string };
export type SongGimmicks = { winter?: GimmickState; new_year?: GimmickState };

export function localGimmickTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value) ? new Date(value).getTime() : NaN;
}

function gimmick(value: unknown): GimmickState | undefined {
  if (!value || typeof value !== "object") return;
  const { fits, starts, ends, countdown_to } = value as Partial<GimmickState>;
  if (typeof fits !== "boolean" || typeof starts !== "string" || typeof ends !== "string" ||
      !Number.isFinite(localGimmickTime(starts)) || !(localGimmickTime(ends) > localGimmickTime(starts))) return;
  return { fits, starts, ends, countdown_to: typeof countdown_to === "string" && Number.isFinite(localGimmickTime(countdown_to))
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

/** When a season is on anywhere on Earth, from UTC+14 to UTC-12. */
export function seasonSpan({ starts, ends }: { starts: string; ends: string }) {
  return { from: Date.parse(starts + "Z") - 14 * hour, until: Date.parse(ends + "Z") + 12 * hour };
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
