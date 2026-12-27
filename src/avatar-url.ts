import { isString } from "./value-types";

export function safeAvatarUrl(value: unknown): string | undefined {
  if (!isString(value) || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol === "https:" && !url.username && !url.password) return url.href;
}
