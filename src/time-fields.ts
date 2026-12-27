// Each successful read consumes one unsigned field and its delimiter.
// On malformed input the caller resumes at the next possible marker.
export class TimeFields {
  at = 0;
  constructor(readonly row: string) {}

  next(marker: string) {
    const open = this.row.indexOf(marker, this.at);
    this.at = open + 1;
    return open;
  }

  // Read a clock after its opening bracket. ESLyric accepts variable
  // width seconds. LRC requires two digits and adds fractions separately,
  // which matters for rounding close to half-millisecond boundaries.
  clock(format: "lrc" | "eslrc") {
    const minutes = this.read(":");
    if (minutes === undefined) return;

    const strict = format === "lrc";
    const stop = this.at + 2;
    const delimiter = strict ? this.row[stop] : "]";
    if (delimiter !== "." && delimiter !== "]") return;
    const seconds = this.read(delimiter, strict ? undefined : "decimal");
    if (seconds === undefined || (strict && this.at !== stop + 1)) return;
    const fraction = delimiter === "." ? this.read("]", "fraction") : 0;
    if (fraction !== undefined) return (60 * minutes + seconds + fraction) * 1000;
  }

  // Scale is zero before the decimal point and one until the first
  // fractional digit. Neither leading nor trailing points are valid.
  read(delimiter: string, mode?: "decimal" | "fraction") {
    const start = this.at;
    let value = 0;
    let scale = mode === "fraction" ? 1 : 0;
    for (let end = start; end < this.row.length; end++) {
      const digit = this.row.charCodeAt(end) - 48;
      if (digit >= 0 && digit <= 9) {
        value = value * 10 + digit;
        scale *= 10;
      } else if (mode === "decimal" && this.row[end] === "." && !scale && end > start) {
        scale = 1;
      } else {
        if (this.row[end] !== delimiter || end === start || scale === 1) break;
        this.at = end + 1;
        // Beyond 15 digits the accumulator can lose integer precision.
        if (end - start > 15) return Number(this.row.slice(mode === "fraction" ? start - 1 : start, end));
        return scale ? value / scale : value;
      }
    }
  }
}
