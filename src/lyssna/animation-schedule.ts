import type { Line } from "./types";

/**
 * Add a row when its start passes. The animator removes it once the last
 * spring settles, which can be later than its end or the next row's start.
 */
export class AnimationSchedule {
  private cursor = 0;
  private time = -Infinity;
  private pending = new Set<number>();

  constructor(private lines: Line[], private order: number[]) {
    order.sort((a, b) => lines[a].start_ms - lines[b].start_ms);
  }

  reset() {
    this.cursor = 0;
    this.time = -Infinity;
    this.pending.clear();
  }

  due(time: number) {
    if (time < this.time) {
      // Revisit reached rows once so completed wipes can rewind, and rows
      // that are now in the future can clear their inline styles.
      for (let i = 0; i < this.cursor; i++) this.pending.add(this.order[i]);
      this.cursor = 0;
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
