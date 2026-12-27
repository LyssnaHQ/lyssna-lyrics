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

  readonly #lines: Line[];
  readonly #order: number[];
  readonly #ends: number[];

  constructor(lines: Line[], order: number[], ends: number[]) {
    this.#lines = lines;
    this.#order = order;
    this.#ends = ends;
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
    return this.#order.map(index => {
      // A zero-length line wipe uses a one millisecond duration.
      latest = Math.max(latest, this.#lines[index].start_ms + 1, this.#ends[index]);
      // An unknown end cannot rule out an earlier overlap.
      return Number.isNaN(latest) ? Infinity : latest;
    });
  }

  // Word springs stay pending until the animator clears their styles.
  // A fill can paint its final value right away, skipping the queue entirely.
  due(time: number, playbackTime: number, paint?: (index: number, time: number) => boolean) {
    if (!this.#order.length) return this.#pending;
    if (paint) {
      for (const index of this.#pending) {
        if (!paint(index, playbackTime)) this.#pending.delete(index);
      }
    }
    const previous = this.#cursor;
    const rewind = time < this.#time;
    if (rewind) this.#latestEnd ??= this.#endTimes();
    if (this.#latestEnd && (rewind || (!paint && this.#latestEnd[previous] <= playbackTime))) {
      this.#cursor = upperBound(this.#latestEnd, playbackTime);
    }
    this.#time = time;
    while (this.#cursor < this.#order.length) {
      const index = this.#order[this.#cursor];
      if (this.#lines[index].start_ms > time) break;
      if (paint ? paint(index, playbackTime) : playbackTime < this.#ends[index]) this.#pending.add(index);
      this.#cursor++;
    }
    // Clear filled rows beyond the new cursor on rewind.
    if (paint && rewind) {
      for (let i = this.#cursor; i < previous; i++) paint(this.#order[i], playbackTime);
    }
    return this.#pending;
  }
}
