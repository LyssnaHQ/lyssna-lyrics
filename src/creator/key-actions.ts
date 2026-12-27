import { isString } from "../value-types";
import { readLocalJson, writeLocalJson } from "../local-storage";
import { creatorPreferenceChanged } from "./preference-event";

export const KEY_ACTIONS = [
  ["start", "Start word"],
  ["next", "End word and start next"],
  ["end", "End word"],
  ["previous", "Previous word"],
  ["following", "Next word"],
  ["lineUp", "Previous line"],
  ["lineDown", "Next line"],
  ["jumpBack", "Jump to previous word"],
  ["jumpForward", "Jump to next word"],
  ["replay", "Replay line"],
  ["slower", "Slower"],
  ["faster", "Faster"],
  ["normalSpeed", "Normal speed"],
  ["clear", "Clear word"],
] as const;

export type KeyAction = (typeof KEY_ACTIONS)[number][0];
export type KeyMap = Record<KeyAction, string>;

// AMLL TTML Tool's defaults, except replay, which AMLL has no key for.
export const DEFAULT_KEYS: KeyMap = {
  start: "f",
  next: "g",
  end: "h",
  previous: "a",
  following: "d",
  lineUp: "w",
  lineDown: "s",
  jumpBack: "r",
  jumpForward: "y",
  replay: "t",
  slower: "[",
  faster: "]",
  normalSpeed: "'",
  clear: "c",
};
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
    for (const [action] of KEY_ACTIONS)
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
  for (const [action] of KEY_ACTIONS) {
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
  const holder = KEY_ACTIONS.find(([item]) => keys[item] === key)?.[0];
  const next = { ...keys, [action]: key };
  if (holder && holder !== action) next[holder] = keys[action];
  return next;
}

export const keyLabel = (key: string) =>
  key === "delete" ? "Del" : key.length === 1 ? key.toUpperCase() : key;
