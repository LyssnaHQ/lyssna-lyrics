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
