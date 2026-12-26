import { tryWriteLocal } from "../local-storage";

export const creatorPreferenceEvent = "lyssna-lyrics:creator-preference";

export function creatorPreferenceChanged() {
  window.dispatchEvent(new Event(creatorPreferenceEvent));
}

export function saveCreatorPreference(key: string, value: string | null) {
  tryWriteLocal(key, value, creatorPreferenceChanged);
}
