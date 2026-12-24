export function retryAfterMs(header: string | null | undefined, now = Date.now()) {
  const value = header?.trim();
  if (!value) return;
  const wait = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  if (Number.isFinite(wait) && wait >= 0) return wait;
}
