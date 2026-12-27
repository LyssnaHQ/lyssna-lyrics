import { tryReadLocal } from "../local-storage";
import { saveCreatorPreference } from "./preference-event";
import { autoDetectBpmKey } from "./ttml-timing-view";

// Each toggle stores only an override. Settings reset uses the same keys.
const definitions = {
  autoDetectBpm: [autoDetectBpmKey, true],
  suggestDuet: ["lyssna.ttml-suggest-duet", true],
  autoSplit: ["lyssna.ttml-auto-split-new-drafts", true],
  classic: ["lyssna.ttml-classic-tabs", false],
  wordRoman: ["lyssna.ttml-word-roman", false],
  showFixSplits: ["lyssna.ttml-show-fix-ing-splits", false],
  timeReadings: ["lyssna.ttml-sync-roman", false],
  predictAfterPause: ["lyssna.ttml-predict-after-pause", false],
  replayOnDoubleClick: ["lyssna.ttml-replay-on-double-click", true],
  spectrogram: ["lyssna.ttml-spectrogram", false],
} as const;

export type CreatorToggle = keyof typeof definitions;
export type CreatorToggles = Record<CreatorToggle, boolean>;
const names = Object.keys(definitions) as CreatorToggle[];
export const creatorToggleKeys = names.map(name => definitions[name][0]);

export function readCreatorToggles(): CreatorToggles {
  const toggles = {} as CreatorToggles;
  for (const name of names) {
    const [key, defaultOn] = definitions[name];
    const stored = tryReadLocal(key);
    toggles[name] = defaultOn ? stored !== "0" : stored === "1";
  }
  return toggles;
}

export function saveCreatorToggle(name: CreatorToggle, on: boolean) {
  const [key, defaultOn] = definitions[name];
  saveCreatorPreference(key, on === defaultOn ? null : on ? "1" : "0");
}
