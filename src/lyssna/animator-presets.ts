import { isNumber, isString } from "../value-types";
import { decodeBase64 } from "../inline-assets";
import {
  ANIMATOR_DEFAULTS,
  animatorFields,
  choosePreset,
  clampValue,
  cleanAnimatorValues,
  cleanSavedPresets,
  completeValues,
  hasPresetName,
  presetOf,
  type AnimatorDetail,
  type AnimatorParameterId,
  type AnimatorSettings,
  type AnimatorValues,
} from "./animator-tuning";

// Preset editing, Randomize and sharing from the fork's Animator/Tuning.ts
// (AGPL-3.0). Playback only needs the values in animator-tuning.ts.
export const ANIMATOR_DETAILS: AnimatorDetail[] = [
  "Basic",
  "Advanced",
  "Full",
  "Full + Extras",
];

type Spring = "scale" | "vertical" | "glow";
type Strength = "verticalStrength" | "glowStrength" | "blurStrength";
export interface AnimatorParameter {
  id: AnimatorParameterId;
  group: string;
  level: AnimatorDetail;
  label: string;
  description: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

function strength(id: Strength, group: string, label: string, output: string): AnimatorParameter {
  return {
    id, group, level: "Basic", label,
    description: `Multiplies existing ${output} output. 1 is current behavior.`,
    min: 0, max: 3, step: 0.01,
  };
}

function spring(
  id: Spring, group: string, label: string, description: string,
): AnimatorParameter[] {
  return [
    {
      id: `${id}Frequency`, group, level: "Advanced",
      label: label + " spring frequency",
      description: description + " spring frequency.",
      min: 0.1, max: 10, step: 0.05, unit: "Hz",
    },
    {
      id: `${id}Damping`, group, level: "Advanced",
      label: label + " spring damping",
      description: description + " spring damping ratio.",
      min: 0.05, max: 2, step: 0.01,
    },
  ];
}

export const ANIMATOR_PARAMETERS: readonly AnimatorParameter[] = [
  {
    id: "wordPeakScale", group: "Words", level: "Basic",
    label: "Word peak scale",
    description: "Peak word scale during timing animation.",
    min: 0, max: 2, step: 0.005,
  },
  {
    id: "letterPeakScale", group: "Letters", level: "Basic",
    label: "Emphasis peak scale",
    description: "Peak emphasis-letter scale during timing animation.",
    min: 0, max: 2, step: 0.005,
  },
  strength("verticalStrength", "Motion", "Vertical-motion strength", "vertical curve"),
  strength("glowStrength", "Glow", "Glow strength", "glow curve"),
  strength("blurStrength", "Blur", "Blur strength", "blur"),
  ...spring("scale", "Words", "Scale", "Word and letter scale"),
  ...spring("vertical", "Motion", "Vertical", "Vertical-motion"),
  ...spring("glow", "Glow", "Glow", "Glow"),
];

function animatorValue(id: AnimatorParameterId, value: unknown) {
  const field = animatorFields.find(item => item.id === id)!;
  return isNumber(value) && Number.isFinite(value) ? clampValue(field, value) : ANIMATOR_DEFAULTS[id];
}

/** Editing a value switches to Custom. */
export function setValue(
  settings: AnimatorSettings,
  id: AnimatorParameterId,
  value: number,
): AnimatorSettings {
  const base =
    presetOf(settings) === "Custom"
      ? settings
      : choosePreset(settings, "Custom");
  return {
    ...base,
    preset: "Custom",
    custom: { ...base.custom, [id]: animatorValue(id, value) },
  };
}
export const resetValues = (settings: AnimatorSettings): AnimatorSettings => ({
  ...settings,
  custom: { ...ANIMATOR_DEFAULTS },
});
export function savedPreset(settings: AnimatorSettings, id?: string | null) {
  return Array.isArray(settings.saved)
    ? settings.saved.find(item => hasPresetName(item) && item.id === id)
    : undefined;
}

/** The saved-preset list's built-in entry: Lyssna (Default)'s values. */
export const DEFAULT_PRESET_ID = "default";
export function loadPreset(
  settings: AnimatorSettings,
  id: string,
): AnimatorSettings {
  if (id === DEFAULT_PRESET_ID) {
    return { ...settings, preset: "Custom", custom: { ...ANIMATOR_DEFAULTS }, selected: id };
  }
  const preset = savedPreset(settings, id);
  if (!preset) return settings;
  return { ...settings, preset: "Custom", custom: completeValues(preset.values), selected: id };
}
const newId = () =>
  `animator-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
/** Saves Custom tuning under a name; a matching name is overwritten. */
export function savePreset(
  settings: AnimatorSettings,
  name: string,
): AnimatorSettings {
  const trimmed = name.trim();
  if (!trimmed) return settings;
  const presets = cleanSavedPresets(settings.saved);
  const key = trimmed.toLocaleLowerCase();
  const existing = presets.find((item) => item.name.toLocaleLowerCase() === key);
  const values = completeValues(settings.custom);
  const id = existing?.id ?? newId();
  // cleanSavedPresets made a private copy. Replace every matching ID,
  // including duplicates in imported settings.
  if (existing) {
    for (let i = 0; i < presets.length; i++) {
      if (presets[i].id === id) presets[i] = { id, name: trimmed, values };
    }
  } else {
    presets.push({ id, name: trimmed, values });
  }
  return { ...settings, saved: presets, selected: id };
}
export function deletePreset(
  settings: AnimatorSettings,
  id: string,
): AnimatorSettings {
  return {
    ...settings,
    saved: cleanSavedPresets(settings.saved).filter((item) => item.id !== id),
    selected: settings.selected === id ? null : settings.selected,
  };
}
const SHARE_PREFIX = "SLP1:";
const LEGACY_SHARE_PREFIX = "SLAP1:";
const INVALID_CODE = "Preset code is invalid or damaged.";

/** The fork's share code: `SLP1:<name>|v1,v2,…` in parameter order. */
export function shareCode(name: string, source: unknown): string {
  const values = completeValues(source);
  return `${SHARE_PREFIX}${encodeURIComponent(name.trim() || "Shared Preset")}|${animatorFields.map(({ id }) => values[id]).join(",")}`;
}

function parseShareCode(code: string): { name: unknown; values: AnimatorValues } {
  if (code.length > 65_536) throw new Error("Preset code is too large.");
  if (code.startsWith(SHARE_PREFIX)) {
    const separator = code.indexOf("|", SHARE_PREFIX.length);
    if (separator < 0) throw new Error(INVALID_CODE);
    let name: string;
    try {
      name = decodeURIComponent(code.slice(SHARE_PREFIX.length, separator));
    } catch {
      throw new Error(INVALID_CODE);
    }
    const raw = code.slice(separator + 1).split(",");
    if (raw.length !== animatorFields.length)
      throw new Error("Preset code has missing animator values.");
    const values = {} as AnimatorValues;
    let index = 0;
    for (const field of animatorFields) {
      const token = raw[index++];
      const value = Number(token);
      if (!token.trim() || !Number.isFinite(value))
        throw new Error("Preset code has invalid animator values.");
      values[field.id] = clampValue(field, value);
    }
    return { name, values };
  }
  if (code.startsWith(LEGACY_SHARE_PREFIX)) {
    let parsed: unknown;
    try {
      const data = code.slice(LEGACY_SHARE_PREFIX.length);
      const base64 = data.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - data.length % 4) % 4);
      parsed = JSON.parse(new TextDecoder().decode(decodeBase64(base64)));
    } catch {
      throw new Error(INVALID_CODE);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error("Preset code has no preset data.");
    const input = parsed as { name?: unknown; values?: unknown };
    const values = cleanAnimatorValues(input.values);
    if (!Object.keys(values).length)
      throw new Error("Preset has no recognized animator values.");
    return { name: input.name, values: { ...ANIMATOR_DEFAULTS, ...values } };
  }
  throw new Error("Not an animator preset.");
}

/** Imports a share code as a new saved preset and loads it. */
export function importCode(
  settings: AnimatorSettings,
  code: string,
): { settings: AnimatorSettings; name: string } {
  const input = parseShareCode(code);
  const baseName = (isString(input.name) && input.name.trim().slice(0, 80)) || "Imported Preset";
  const saved = cleanSavedPresets(settings.saved);
  const taken = new Set(saved.map((preset) => preset.name.toLocaleLowerCase()));
  let name = baseName,
    suffix = 2;
  while (taken.has(name.toLocaleLowerCase()))
    name = `${baseName} (${suffix++})`;
  const preset = {
    id: newId(),
    name,
    values: input.values,
  };
  saved.push(preset);
  return {
    name,
    settings: {
      ...settings,
      preset: "Custom",
      custom: preset.values,
      saved,
      selected: preset.id,
    },
  };
}
/** Random slider steps for the shown parameters, as the fork's Randomize. */
export function randomize(
  settings: AnimatorSettings,
  visible: readonly AnimatorParameter[],
  random = Math.random,
): AnimatorSettings {
  const next = completeValues(settings.custom);
  for (const item of visible) {
    const steps = Math.round((item.max - item.min) / item.step);
    next[item.id] =
      Math.round(
        (item.min + Math.floor(random() * (steps + 1)) * item.step) * 100,
      ) / 100;
  }
  return { ...settings, preset: "Custom", custom: next, selected: null };
}
/** Parameters shown at a detail level. */
export function visibleParameters(detail: AnimatorDetail = "Basic") {
  const level = Math.max(0, ANIMATOR_DETAILS.indexOf(detail));
  return ANIMATOR_PARAMETERS.filter(item => ANIMATOR_DETAILS.indexOf(item.level) <= level);
}
