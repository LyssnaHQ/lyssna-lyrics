import { isString } from "../value-types";
import { readLocalJson, writeLocalJson } from "../local-storage";
import { creatorPreferenceChanged } from "./preference-event";
import { DEFAULT_KEYS, KEY_ACTIONS, type KeyAction } from "./preference-ids";

export { DEFAULT_KEYS, KEY_ACTIONS, type KeyAction };
export type KeyMap = Record<KeyAction, string>;

// Arrows, Space, Backspace, Delete and Ctrl shortcuts stay fixed.
export const RESERVED = new Set([
  "delete",
  " ",
  "arrowleft",
  "arrowright",
  "arrowup",
  "arrowdown",
  "backspace",
  "escape",
  "tab",
  "enter",
  "shift",
  "control",
  "alt",
  "meta",
]);

const KEYS_STORAGE = "lyssna.ttml-keys";

export function loadKeys(): KeyMap {
  try {
    const saved = readLocalJson(KEYS_STORAGE, {});
    const keys = { ...DEFAULT_KEYS };
    for (const action of KEY_ACTIONS)
      if (
        isString(saved?.[action]) &&
        saved[action] &&
        !RESERVED.has(saved[action])
      )
        keys[action] = saved[action];
    return keys;
  } catch {
    return { ...DEFAULT_KEYS };
  }
}
export function saveKeys(keys: KeyMap) {
  try {
    writeLocalJson(KEYS_STORAGE, keys);
    creatorPreferenceChanged();
  } catch {
    // The bindings still apply until the creator closes.
  }
}

// Build once per key map. A duplicate in old preferences keeps the
// first action in display order, just like the original linear lookup.
export function keyBindings(keys: KeyMap) {
  const bindings = new Map<string, KeyAction>();
  for (const action of KEY_ACTIONS) {
    const key = keys[action];
    if (!bindings.has(key)) bindings.set(key, action);
  }
  return bindings;
}

export function fixedAction(key: string, rtl: boolean): KeyAction | undefined {
  switch (key) {
    case "ArrowLeft": return rtl ? "following" : "previous";
    case "ArrowRight": return rtl ? "previous" : "following";
    case "ArrowUp": return "lineUp";
    case "ArrowDown": return "lineDown";
    case "Backspace": return "clear";
  }
}

/** Gives `action` the key, swapping with any action that had it. */
export function rebind(keys: KeyMap, action: KeyAction, key: string): KeyMap {
  const holder = KEY_ACTIONS.find(item => keys[item] === key);
  const next = { ...keys, [action]: key };
  if (holder && holder !== action) next[holder] = keys[action];
  return next;
}

export const keyLabel = (key: string) =>
  key === "delete" ? "Del" : key.length === 1 ? key.toUpperCase() : key;
