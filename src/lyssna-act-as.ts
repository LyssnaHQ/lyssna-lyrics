import { isNumber, isString } from "./value-types";
import { removeLocal, readLocalJson, writeLocalJson, tryReadLocal } from "./local-storage";
/**
 * Admins can act as another Lyssna account, including a reserved account. The choice expires after four hours
 * or on sign-out. The API only honours it for admins.
 */
const key = "lyssna-lyrics.api.act-as";
export const actAsChanged = "lyssna-lyrics:act-as";
const lifetime = 4 * 60 * 60 * 1000;

export type ActAs = { id: string; username: string; until: number };

let memory: ActAs | undefined;
let memoryOnly = false;

export function readActAs(): ActAs | undefined {
  let stored: unknown = memory;
  try {
    if (!memoryOnly) stored = readLocalJson(key);
  } catch { /* Memory only. */ }
  const item = stored as Partial<ActAs> | null | undefined;
  if (!item || !isString(item.id) || !isString(item.username) || !isNumber(item.until)) return;
  if (item.until <= Date.now() || !/^[0-9a-f-]{36}$/i.test(item.id)) {
    clearActAs();
    return;
  }
  return { id: item.id, username: item.username, until: item.until };
}

export function setActAs(user: { id: string; username: string }) {
  memory = { id: user.id, username: user.username, until: Date.now() + lifetime };
  try {
    writeLocalJson(key, memory);
    memoryOnly = false;
  } catch { memoryOnly = true; }
  window.dispatchEvent(new Event(actAsChanged));
}

export function clearActAs() {
  const had = memory !== undefined || tryReadLocal(key) !== null;
  memory = undefined;
  try {
    removeLocal(key);
    memoryOnly = false;
  } catch { memoryOnly = true; }
  if (had) window.dispatchEvent(new Event(actAsChanged));
}

export function subscribeActAs(update: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) update();
  };
  window.addEventListener(actAsChanged, update);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(actAsChanged, update);
    window.removeEventListener("storage", onStorage);
  };
}

/** Adds the chosen account to an API path that supports acting as another user. */
export function withActAs(path: string, chosen = readActAs()) {
  return chosen ? `${path}${path.includes("?") ? "&" : "?"}as=${chosen.id}` : path;
}
