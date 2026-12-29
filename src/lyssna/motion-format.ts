const tenths = Array.from({ length: 10 }, (_, n) => "." + n);
const hundredths = Array.from({ length: 100 }, (_, n) => "." + String(n).padStart(2, "0"));
const decimalPrefixes = [".", ".0", ".00", ".000", ".0000"];
const powers = [1, 10, 100, 1000, 10000, 100000];

/** Format short CSS and SVG numbers without losing trailing zeroes.
 * Multiplication can round either side of a decimal midpoint onto the
 * midpoint itself. Let toFixed inspect the original value in that case. */
export function fixed(value: number, digits: 1 | 2 | 3 | 4 | 5) {
  const base = powers[digits];
  const scaled = Math.abs(value) * base;
  const rounded = Math.round(scaled);
  if (!(scaled < 1e9) || rounded - scaled === 0.5) return value.toFixed(digits);

  const whole = Math.trunc(rounded / base);
  const fraction = rounded - whole * base;
  if (digits <= 2) return (value < 0 ? "-" : "") + whole + (digits === 1 ? tenths : hundredths)[fraction];
  // Include leading zeroes in the separator so the fraction can be
  // appended directly, without padding a temporary string.
  const width = fraction < 10 ? 1 : fraction < 100 ? 2 : fraction < 1000 ? 3 : fraction < 10000 ? 4 : 5;
  return (value < 0 ? "-" : "") + whole + decimalPrefixes[digits - width] + fraction;
}

// Cache common CSS strings on first use. Start and count are in the
// last decimal place, so unused effects need no table at startup.
export function cssValues(digits: 1 | 2 | 3 | 4, start: number, count: number, prefix = "", suffix = "") {
  const base = powers[digits];
  let values: string[] | undefined;
  return (value: number) => {
    const scaled = Math.abs(value) * base;
    const rounded = Math.round(scaled);
    // Give negatives their own zero slot. As in fixed(), never reuse a
    // rounded midpoint without checking the original value.
    const index = (value < 0 ? -rounded - 1 : rounded) - start;
    if (index >= 0 && index < count && rounded - scaled !== 0.5) {
      values ??= new Array<string>(count);
      return values[index] ??= prefix + value.toFixed(digits) + suffix;
    }
    return prefix + fixed(value, digits) + suffix;
  };
}

// Cover common scales from 1 to 1.025, lifts from -0.02 to 0.01em,
// blur from 4 to 8px and opacity up to 50%. Other values still use fixed().
export const scaleText = /* @__PURE__ */ cssValues(4, 10000, 250);
export const liftText = /* @__PURE__ */ cssValues(4, -200, 300, "0 ", "em");
export const radiusText = /* @__PURE__ */ cssValues(2, 400, 400, "", "px");
export const opacityText = /* @__PURE__ */ cssValues(1, 0, 500);
