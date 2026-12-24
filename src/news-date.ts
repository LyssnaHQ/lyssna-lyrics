const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function newsDate(date?: string) {
  const ms = Date.parse(date ?? "");
  return Number.isFinite(ms) ? dateFormat.format(ms) : undefined;
}
