import { isString } from "../value-types";
import { createChangeListeners } from "../change-listeners";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { lyssnaRequest } from "../lyssna-api";
import { cachedLyssnaProfile, lyssnaAccountRequest } from "../lyssna-account";
import { readActAs } from "../lyssna-act-as";
import { canReview } from "./review-api";
import { artistNames, voicesOf } from "./song-parts";
import {
  artistKey,
  suggestVoiceColors,
  validVoiceColor,
  hasMultipleVoices,
  type StoredVoiceColor,
} from "./voice-palette";

export type VoiceColorAnswer = Record<string, StoredVoiceColor>;

// Artists' colours and the suggestions turned down, until the app closes.
let state = {
  stored: new Map<string, StoredVoiceColor>() as ReadonlyMap<
    string,
    StoredVoiceColor
  >,
  dismissed: new Map<string, ReadonlySet<string>>() as ReadonlyMap<
    string,
    ReadonlySet<string>
  >,
};
const asked = new Set<string>();
// A late Genius or palette response must not undo a reviewer's change.
const changedHere = new Set<string>();
const { subscribe, notify } = createChangeListeners();
const update = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  notify();
};

export function learnVoiceColors(answer?: VoiceColorAnswer | null, onlyMissing = false) {
  if (!answer) return;
  let stored: Map<string, StoredVoiceColor> | undefined;
  for (const each of Object.values(answer)) {
    if (!isString(each?.name)) {
      // Reject malformed lookup batches so their names can be retried.
      if (onlyMissing) throw new TypeError();
      continue;
    }
    if (!each.name || !isString(each.color) || !validVoiceColor(each.color)) continue;
    // Normalize again because Go and JavaScript casing can differ.
    const key = artistKey(each.name);
    if (changedHere.has(key) || (onlyMissing && state.stored.has(key))) continue;
    const color = each.color.toLowerCase();
    const previous = (stored ?? state.stored).get(key);
    if (previous?.name === each.name && previous.color === color && previous.source === each.source) continue;
    stored ??= new Map(state.stored);
    stored.set(key, { ...each, color });
  }
  if (stored) update({ stored });
}

const API_NAMES = 100;

async function fetchVoiceColors(names: [string, string][]) {
  const wanted = names.filter(
    ([key, name]) =>
      key && name.length <= 200 && !asked.has(key) && !state.stored.has(key),
  );
  for (let at = 0; at < wanted.length; at += API_NAMES) {
    const batch = wanted.slice(at, at + API_NAMES);
    batch.forEach(([key]) => asked.add(key));
    try {
      const query = new URLSearchParams();
      for (const [, name] of batch) query.append("name", name);
      const response = await lyssnaRequest("/v1/voice-colors?" + query, { waitForInstall: true });
      if (!response?.ok) throw new Error("Color lookup failed");
      const answer: { colors?: VoiceColorAnswer } = await response.json();
      // A default saved meanwhile is newer than this answer.
      learnVoiceColors(answer?.colors, true);
    } catch {
      // Suggestions are optional; the next edit asks again.
      batch.forEach(([key]) => asked.delete(key));
    }
  }
}

async function changeDefault(name: string, color?: string) {
  const profile = cachedLyssnaProfile();
  if (!profile || !canReview(profile.role) || readActAs()) throw new Error("Sign in as a reviewer first.");
  if (!name.trim() || name.length > 200 || /^\.{1,2}$/.test(name) || (color && !validVoiceColor(color)))
    throw new Error("Invalid artist or color.");
  const result = await lyssnaAccountRequest("/v1/voice-colors/" + encodeURIComponent(name),
    color ? { color } : undefined, color ? "PUT" : "DELETE", profile.id, true);
  if (!result?.ok) {
    const issue = await result?.json().catch(() => null);
    throw new Error(issue?.message || "Could not update the artist color.");
  }
}

export async function saveVoiceColor(name: string, color: string) {
  await changeDefault(name, color);
  const key = artistKey(name);
  changedHere.add(key);
  update({ stored: new Map(state.stored).set(key, { name, color: color.toLowerCase(), source: "reviewer" }) });
}

export async function clearVoiceColor(name: string) {
  await changeDefault(name);
  const stored = new Map(state.stored);
  const key = artistKey(name);
  changedHere.add(key);
  stored.delete(key);
  asked.add(key);
  update({ stored });
}

export function dismissSuggestions(
  uri: string,
  changes: ReadonlyMap<string, boolean>,
) {
  if (!changes.size) return;
  const keys = new Set(state.dismissed.get(uri));
  for (const [key, dismissed] of changes)
    if (dismissed) keys.add(key);
    else keys.delete(key);
  update({ dismissed: new Map(state.dismissed).set(uri, keys) });
}

const NONE: ReadonlySet<string> = new Set();

export function useStoredVoiceColors(uri?: string) {
  const { stored, dismissed } = useSyncExternalStore(subscribe, () => state);
  return { stored, dismissed: (uri && dismissed.get(uri)) || NONE };
}

/** Asks for the colours of a song's artists once a run of edits settles. */
export function useVoiceColorFetch(voices: readonly string[], beginTask?: () => () => void) {
  const names = useMemo(() => {
    if (!hasMultipleVoices(voices)) return "";
    const artists = new Map<string, string>();
    for (const voice of voices) {
      for (const name of artistNames(voice)) artists.set(artistKey(name), name);
    }
    return JSON.stringify([...artists].sort(([a], [b]) => a < b ? -1 : 1));
  }, [voices]);
  useEffect(() => {
    if (!names) return;
    const finish = beginTask?.();
    const timer = window.setTimeout(
      () => void fetchVoiceColors(JSON.parse(names)).finally(finish),
      400,
    );
    return () => { window.clearTimeout(timer); finish?.(); };
  }, [names, beginTask]);
}

export function headingVoices(lines: readonly { part?: string; singer?: string }[], skip?: number) {
  const voices: string[] = [];
  lines.forEach((line, index) => {
    if (index !== skip && line.part && line.singer) {
      for (const voice of voicesOf(line.singer)) voices.push(voice);
    }
  });
  return voices;
}

/** A song's picks with the suggestions it shows where nothing is picked. */
export function shownVoicePalette(
  voices: readonly string[],
  picked: ReadonlyMap<string, string>,
  stored: ReadonlyMap<string, StoredVoiceColor>,
  dismissed: ReadonlySet<string>,
): ReadonlyMap<string, string> {
  const shown = new Map(picked);
  for (const [key, { color }] of suggestVoiceColors(
    voices,
    picked,
    stored,
    dismissed,
  ))
    if (!picked.has(key) && !dismissed.has(key)) shown.set(key, color);
  return shown;
}
