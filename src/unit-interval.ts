export function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

/** Ease from zero to one with a flat slope at both ends. */
export function smoothRamp(value: number) {
  const progress = clamp01(value);
  return progress * progress * (3 - 2 * progress);
}
