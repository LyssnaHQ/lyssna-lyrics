export const creatorPreferenceEvent = "lyssna-lyrics:creator-preference";

export function creatorPreferenceChanged() {
  window.dispatchEvent(new Event(creatorPreferenceEvent));
}
