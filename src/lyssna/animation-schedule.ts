import { sortVocals, upperBound } from "../timeline";
import type { Line } from "./types";

/**
 * Add a row when its start passes. The animator removes it once the last
 * spring settles, which can be later than its end or the next row's start.
 */
export class AnimationSchedule<T> {
  #cursor = 0;
  #entry = -Infinity;
  #playback = -Infinity;
  // Newly due rows have no paint or springs until their first frame.
  readonly pending = new Map<number, T | undefined>();
  #latestEnd?: number[];

  readonly #lines: Line[];
  readonly #order: number[];
  readonly #ends: number[];

  constructor(lines: Line[], order: number[], ends: number[]) {
    this.#lines = lines;
    this.#order = order;
    this.#ends = ends;
    sortVocals(order, index => lines[index].start_ms);
  }

  reset() {
    this.#cursor = 0;
    // The two clocks still identify backward seeks after a reset.
    this.pending.clear();
  }

  // A long backing vocal may overlap many later lines. The latest end
  // through each row lets rewinds stop once every earlier row is over.
  #endTimes() {
    let latest = -Infinity;
    return this.#order.map(index => {
      latest = Math.max(latest, this.#ends[index]);
      // An unknown end cannot rule out an earlier overlap.
      return Number.isNaN(latest) ? Infinity : latest;
    });
  }

  due(entryTime: number, playbackTime: number) {
    if (!this.#order.length) return this.pending;
    // A pause changes the spring lead independently of playback.
    const rewind = entryTime < this.#entry || playbackTime < this.#playback;
    this.#entry = entryTime;
    this.#playback = playbackTime;
    if (rewind) this.#latestEnd ??= this.#endTimes();
    if (this.#latestEnd && (rewind || this.#latestEnd[this.#cursor] <= playbackTime)) {
      this.#cursor = upperBound(this.#latestEnd, playbackTime);
    }
    while (this.#cursor < this.#order.length) {
      const index = this.#order[this.#cursor];
      if (this.#lines[index].start_ms > entryTime) break;
      if (playbackTime < this.#ends[index] && !this.pending.has(index)) this.pending.set(index, undefined);
      this.#cursor++;
    }
    return this.pending;
  }
}
