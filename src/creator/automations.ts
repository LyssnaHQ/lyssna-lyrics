import { tryReadLocal } from "../local-storage";
import { saveCreatorPreference } from "./preference-event";
import type { Automation } from "./preference-ids";

export const automationDetails: Record<Automation, [label: string, help: string]> = {
  lyrics: ["Start with available lyrics", "Fill an empty draft with the song's current lyrics even if you skip Auto fetch."],
  times: ["Estimate word times", "Give line-synced lyrics editable word times when starting a draft."],
  sections: ["Add Genius sections", "Look up section headings for lyrics without sections."],
  singers: ["Fill singers from Genius", "Match artists to sections, lines and words. Keep existing credits and section names."],
  colors: ["Suggest singer colors", "Use Lyssna artist colors and blend groups in previews and exports. Colors you pick for this song take priority."],
  hyphens: ["Join hyphenated words", "Remove extra spaces after hyphens when loading or editing lyrics."],
  format: ["Fix formatting", "Apply suggestions automatically. If you change a line's first letter to lowercase, Creator keeps it. Checks still run when this is off."],
  explicit: ["Select explicit version", "Use Spotify's explicit label when a formatting check asks for the song version."],
  pause: ["Pause on repeat", "Pause at the start when the same song loops in Creator."],
};

export const automationKey = (key: Automation) => "lyssna.ttml-auto-" + key;

export const automationStartKey = "lyssna.ttml-automation-start";
export type AutomationStart = "ask" | "always" | "off";

export function readAutomationStart(): AutomationStart {
  const value = tryReadLocal(automationStartKey);
  return value === "always" || value === "off" ? value : "ask";
}

export function saveAutomationStart(value: AutomationStart) {
  saveCreatorPreference(automationStartKey, value === "ask" ? null : value);
}
