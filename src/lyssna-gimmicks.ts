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

/** The countdown opens with the listener's own last day of the year, a full
 *  24 hours out, and runs until the season is over everywhere on Earth. */
export function countdownSpan(ends: string, midnight: number) {
  return { from: midnight - 24 * hour, until: Date.parse(ends + "Z") + 12 * hour };
}

const calendarKey = "lyssna-seasonal-calendar";
let known: SongGimmicks | undefined;

/** The last dates Lyssna gave, so a season starts on time without it. */
export function knownCalendar() {
  if (known) return known;
  try { known = parseSongGimmicks(JSON.parse(localStorage.getItem(calendarKey) ?? "null")); } catch { /* The next answer brings them. */ }
  return known;
}

export function rememberCalendar(calendar: SongGimmicks | undefined) {
  known = calendar;
  try {
    if (calendar) localStorage.setItem(calendarKey, JSON.stringify(calendar));
    else localStorage.removeItem(calendarKey);
  } catch { /* Session only. */ }
}
