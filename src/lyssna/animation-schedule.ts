import { upperBound } from "../timeline";
import type { Line } from "./types";

/**
 * Add a row when its start passes. The animator removes it once the last
 * spring settles, which can be later than its end or the next row's start.
 */
export class AnimationSchedule {
  #cursor = 0;
  #time = -Infinity;
  #pending = new Set<number>();
  #latestEnd?: number[];

  constructor(private lines: Line[], private order: number[], private ends: number[]) {
    order.sort((a, b) => lines[a].start_ms - lines[b].start_ms);
  }

  reset() {
    this.#cursor = 0;
    this.#time = -Infinity;
    this.#pending.clear();
  }

  // A long backing vocal may overlap many later lines. The latest end
  // through each row lets rewinds stop once every earlier row is over.
  #endTimes() {
    let latest = -Infinity;
    return this.order.map(index => {
      // A zero-length line wipe uses a one millisecond duration.
      latest = Math.max(latest, this.lines[index].start_ms + 1, this.ends[index]);
      // An unknown end cannot rule out an earlier overlap.
      return Number.isNaN(latest) ? Infinity : latest;
    });
  }

  due(time: number, playbackTime: number, keepFill = false) {
    if (time < this.#time) {
      this.#latestEnd ??= this.#endTimes();
      const first = upperBound(this.#latestEnd, playbackTime);
      // A completed wipe leaves an inline style to reset on rewind. Word
      // springs already stay pending until the animator clears their styles.
      if (keepFill) {
        for (let i = first; i < this.#cursor; i++) this.#pending.add(this.order[i]);
      }
      this.#cursor = first;
    } else if (!keepFill && this.#latestEnd && this.#latestEnd[this.#cursor] <= playbackTime) {
      this.#cursor = upperBound(this.#latestEnd, playbackTime);
    }
    this.#time = time;
    while (this.#cursor < this.order.length) {
      const index = this.order[this.#cursor];
      if (this.lines[index].start_ms > time) break;
      if (keepFill || playbackTime < this.ends[index]) this.#pending.add(index);
      this.#cursor++;
    }
    return this.#pending;
  }
}
