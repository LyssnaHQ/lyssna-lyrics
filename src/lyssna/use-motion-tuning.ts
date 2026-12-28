import { useMemo } from "react";
import { presetOf, type AnimatorSettings } from "./animator-tuning";

// Saving or renaming a preset does not change the active springs. Settings
// reloads can also replace the custom values with an equivalent object.
export function useMotionTuning(settings?: AnimatorSettings) {
  return useMemo(() => {
    const preset = presetOf(settings);
    const key = preset === "Custom" ? JSON.stringify(settings?.custom ?? {}) : preset;
    return { preset, key };
  }, [settings]);
}
