import { localDate } from "./local-date";
import { isNumber } from "./value-types";

const dateFormat = localDate({ dateStyle: "medium" });

export function newsDate(date?: string | number) {
  const ms = isNumber(date) ? date : Date.parse(date ?? "");
  return Number.isFinite(ms) ? dateFormat(ms) : undefined;
}
