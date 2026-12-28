import { isNumber, isString } from "../value-types";

/** Animator presets and Custom tuning (reimplemented from
 * `src/utils/Lyrics/Animator/Tuning.ts`, AGPL-3.0): parameters, ranges,
 * defaults, value cleaning and saved presets for playback.
 * Lyssna is the fork's Lyssna preset: these defaults on the tuned curves.
 * Legacy is Lyssna's earlier animation. Custom applies edited values. */

export type AnimatorPreset = "Lyssna" | "AppleStyle" | "Legacy" | "Bouncy" | "Custom";
export type AnimatorDetail = "Basic" | "Advanced" | "Full" | "Full + Extras";
export const ANIMATOR_PRESETS: AnimatorPreset[] = [
  "Lyssna",
  "AppleStyle",
  "Bouncy",
  "Legacy",
  "Custom",
];
export const ANIMATOR_PRESET_LABELS: Record<AnimatorPreset, string> = {
  Lyssna: "Lyssna (Default)",
  AppleStyle: "Apple Music Style",
  Bouncy: "Bouncy Lyrics",
  Legacy: "Lyssna (Legacy)",
  Custom: "Custom",
};
// SLP1 codes store only numbers. Keep these keys in their original order.
export const ANIMATOR_DEFAULTS = Object.freeze({
  wordPeakScale: 1.0505,
  letterPeakScale: 1.175,
  verticalStrength: 1,
  glowStrength: 1,
  blurStrength: 1,
  scaleFrequency: 0.88,
  scaleDamping: 0.64,
  verticalFrequency: 1.45,
  verticalDamping: 0.4,
  glowFrequency: 1.18,
  glowDamping: 0.56,
});
export type AnimatorParameterId = keyof typeof ANIMATOR_DEFAULTS;
export type AnimatorValues = Record<AnimatorParameterId, number>;
export interface SavedAnimatorPreset {
  id: string;
  name: string;
  values: AnimatorValues;
}
/** What settings keep for the animator. */
export interface AnimatorSettings {
  preset?: AnimatorPreset;
  detail?: AnimatorDetail;
  custom?: Partial<AnimatorValues>;
  saved?: SavedAnimatorPreset[];
  selected?: string | null;
}
/** Lyssna (Legacy): upstream's values (main 2a14863f) with words resting at
 * full size. The 1.075 peak keeps more of the pop. */
export const LEGACY_ANIMATOR_VALUES: Readonly<AnimatorValues> = Object.freeze({
  ...ANIMATOR_DEFAULTS,
  wordPeakScale: 1.075,
});
const BOUNCY_ANIMATOR_VALUES: Readonly<AnimatorValues> = Object.freeze({
  ...ANIMATOR_DEFAULTS,
  wordPeakScale: 1.2,
  letterPeakScale: 1.5,
  verticalStrength: 15,
  scaleFrequency: 4,
  scaleDamping: 0.28,
  verticalFrequency: 4,
  verticalDamping: 0.28,
});
// Typed values may exceed the sliders. Resolve each range once, including
// when loading a settings file with many saved presets.
const animatorIds = Object.keys(ANIMATOR_DEFAULTS) as AnimatorParameterId[];
export const animatorFields = animatorIds.map(id => {
  if (id.endsWith("Frequency")) return { id, min: 0.001, max: 1000 };
  return { id, min: id.endsWith("Damping") ? 0 : -100, max: 100 };
});

export function clampValue(field: (typeof animatorFields)[number], value: number) {
  return Math.round(Math.min(field.max, Math.max(field.min, value)) * 10_000) / 10_000;
}

// Apply only known, finite values in parameter order. Imports need to
// distinguish an empty preset from one containing the default values.
function applyValues(input: unknown, target: Partial<AnimatorValues>) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const source = input as Record<string, unknown>;
  for (const field of animatorFields) {
    const { id } = field;
    const value = source[id];
    if (isNumber(value) && Number.isFinite(value)) target[id] = clampValue(field, value);
  }
}

export function cleanAnimatorValues(input: unknown): Partial<AnimatorValues> {
  const values: Partial<AnimatorValues> = {};
  applyValues(input, values);
  return values;
}

export function completeValues(input: unknown): AnimatorValues {
  const values = { ...ANIMATOR_DEFAULTS };
  applyValues(input, values);
  return values;
}

export function hasPresetName(input: unknown): input is { id: string; name: string; values?: unknown } {
  const preset = input as Partial<SavedAnimatorPreset> | null;
  return !!preset && typeof preset === "object" && isString(preset.id) && isString(preset.name);
}

export function cleanSavedPresets(input: unknown): SavedAnimatorPreset[] {
  const presets: SavedAnimatorPreset[] = [];
  if (Array.isArray(input)) {
    for (const preset of input) {
      if (hasPresetName(preset)) {
        presets.push({ id: preset.id, name: preset.name, values: completeValues(preset.values) });
      }
    }
  }
  return presets;
}

export function presetOf(settings: AnimatorSettings = {}): AnimatorPreset {
  const stored: unknown = settings.preset;
  // Preserve the selection saved by the previous Canary build.
  if (stored === "Bloom") return "AppleStyle";
  return ANIMATOR_PRESETS.includes(stored as AnimatorPreset) ? stored as AnimatorPreset : "Lyssna";
}
/** The values the animator plays. */
export function animatorValues(
  settings: AnimatorSettings = {},
): AnimatorValues {
  const preset = presetOf(settings);
  if (preset === "Legacy") return { ...LEGACY_ANIMATOR_VALUES };
  if (preset === "Bouncy") return { ...BOUNCY_ANIMATOR_VALUES };
  return preset === "Custom" ? completeValues(settings.custom) : { ...ANIMATOR_DEFAULTS };
}

/** Choosing Custom the first time copies the values playing now. */
export function choosePreset(
  settings: AnimatorSettings,
  preset: AnimatorPreset,
): AnimatorSettings {
  const custom =
    preset === "Custom" && !Object.keys(settings.custom ?? {}).length
      ? animatorValues(settings)
      : settings.custom;
  return { ...settings, preset, custom };
}
