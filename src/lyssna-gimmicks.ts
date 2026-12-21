type GimmickState = { fits: boolean; active?: boolean; starts: string; ends: string; countdown_to?: string };
export type SongGimmicks = { winter?: GimmickState; new_year?: GimmickState };

export function localGimmickTime(value: string) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(value) ? new Date(value).getTime() : NaN;
}

function gimmick(value: unknown): GimmickState | undefined {
  if (!value || typeof value !== "object") return;
  const { active, fits, starts, ends, countdown_to } = value as Partial<GimmickState>;
  if (typeof fits !== "boolean" || typeof starts !== "string" || typeof ends !== "string" ||
      !Number.isFinite(localGimmickTime(starts)) || !(localGimmickTime(ends) > localGimmickTime(starts))) return;
  return { active: active === true, fits, starts, ends, countdown_to: typeof countdown_to === "string" && Number.isFinite(localGimmickTime(countdown_to))
    ? countdown_to : undefined };
}

export function parseSongGimmicks(value: unknown): SongGimmicks | undefined {
  if (!value || typeof value !== "object") return;
  const raw = value as SongGimmicks;
  const winter = gimmick(raw.winter);
  const newYear = gimmick(raw.new_year);
  if (winter || newYear) return { winter, new_year: newYear };
}
