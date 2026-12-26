import type { Line } from "./types";

/**
 * Add a row when its start passes. The animator removes it once the last
 * spring settles, which can be later than its end or the next row's start.
 */
export class AnimationSchedule {
  private cursor = 0;
  private time = -Infinity;
  private pending = new Set<number>();
  private latestEnd?: number[];

  constructor(private lines: Line[], private order: number[], private ends: number[]) {
    order.sort((a, b) => lines[a].start_ms - lines[b].start_ms);
  }

  reset() {
    this.cursor = 0;
    this.time = -Infinity;
    this.pending.clear();
  }

  // A long backing vocal may overlap many later lines. The latest end
  // through each row lets rewinds stop once every earlier row is over.
  private endTimes() {
    let latest = -Infinity;
    return this.order.map(index => {
      // A zero-length line wipe uses a one millisecond duration.
      latest = Math.max(latest, this.lines[index].start_ms + 1, this.ends[index]);
      // An unknown end cannot rule out an earlier overlap.
      return Number.isNaN(latest) ? Infinity : latest;
    });
  }

  due(time: number, playbackTime: number) {
    if (time < this.time) {
      this.latestEnd ??= this.endTimes();
      let first = this.cursor;
      while (first && this.latestEnd[first - 1] > playbackTime) first--;
      // Keep pending springs, including tails after a line's end. Revisit
      // reached rows in start order to restore or clear their inline styles.
      for (let i = first; i < this.cursor; i++) this.pending.add(this.order[i]);
      while (this.cursor && this.lines[this.order[this.cursor - 1]].start_ms > time)
        this.cursor--;
    }
    this.time = time;
    while (this.cursor < this.order.length) {
      const index = this.order[this.cursor];
      if (this.lines[index].start_ms > time) break;
      this.pending.add(index);
      this.cursor++;
    }
    return this.pending;
  }
}
