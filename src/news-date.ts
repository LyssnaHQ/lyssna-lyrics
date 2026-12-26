import { localDate } from "./local-date";

const dateFormat = localDate({ dateStyle: "medium" });

export function newsDate(date?: string) {
  const ms = Date.parse(date ?? "");
  return Number.isFinite(ms) ? dateFormat(ms) : undefined;
}
