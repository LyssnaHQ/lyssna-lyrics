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
  voiceKey,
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
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const update = (next: Partial<typeof state>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

export function learnVoiceColors(answer?: VoiceColorAnswer | null) {
  const found = Object.values(answer ?? {}).filter(
    (each) => typeof each?.name === "string" && !!each.name && !changedHere.has(artistKey(each.name)) &&
      typeof each.color === "string" && validVoiceColor(each.color),
  );
  if (!found.length) return;
  const stored = new Map(state.stored);
  // Keyed again here: Go and JavaScript lowercase a few letters differently.
  for (const each of found)
    stored.set(artistKey(each.name), {
      ...each,
      color: each.color.toLowerCase(),
    });
  update({ stored });
}

const API_NAMES = 100;

async function fetchVoiceColors(names: ReadonlyMap<string, string>) {
  const wanted = [...names].filter(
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
      learnVoiceColors(
        Object.fromEntries(
          Object.entries(answer?.colors ?? {}).filter(
            ([, each]) => !state.stored.has(artistKey(each.name)),
          ),
        ),
      );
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
  changedHere.add(artistKey(name));
  stored.delete(artistKey(name));
  asked.add(artistKey(name));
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
    if (new Set(voices.map(voiceKey).filter(Boolean)).size < 2) return "";
    return JSON.stringify(
      [
        ...new Map(
          voices
            .flatMap((voice) => artistNames(voice))
            .map((name) => [artistKey(name), name] as const),
        ),
      ].sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  }, [voices]);
  useEffect(() => {
    if (!names) return;
    const finish = beginTask?.();
    const timer = window.setTimeout(
      () => void fetchVoiceColors(new Map(JSON.parse(names))).finally(finish),
      400,
    );
    return () => { window.clearTimeout(timer); finish?.(); };
  }, [names, beginTask]);
}

export const headingVoices = (
  lines: readonly { part?: string; singer?: string }[],
) =>
  lines.flatMap((line) =>
    line.part && line.singer ? voicesOf(line.singer) : [],
  );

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
