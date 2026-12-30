import { useEffect, useLayoutEffect, useMemo, useRef, type ReactElement, type RefObject } from "react";
import { logCreatorTiming } from "../diagnostics";
import type { useRowTiming } from "./timing-progress";
import { useCreatorClockState, useCreatorEnvironment } from "./environment";

type Timing = ReturnType<typeof useRowTiming>;
type Singing = ReturnType<Timing["timeline"]["singingAt"]>;
type Frame = {
  position: number;
  playingLine: number;
  liveWord: Singing["latest"];
};

// Keyboard input and the walkthrough also need the clock of the mounted list.
export type RowPlayback = {
  showTap?: (time: number) => void;
  pendingTap?: number;
  followLine?: number;
};

type Props = {
  timing: Timing;
  playing: boolean;
  offset: number;
  tapOffset: number;
  playback: RefObject<RowPlayback>;
  onCursor: () => void;
  onFollow: (line: number) => void;
  children: (index: number, singing: boolean, frame: Frame) => ReactElement;
};

// Keep groups of idle rows intact across clock ticks and editor updates.
// Only exact element matches can keep their existing event handlers.
type RowGroup = (ReactElement | null)[];
function groupRows(rows: RowGroup, previous: RowGroup[]) {
  const size = 16;
  const groups: RowGroup[] = [];
  for (let start = 0; start < rows.length; start += size) {
    const count = Math.min(size, rows.length - start);
    const group = previous[groups.length];
    let same = group?.length === count;
    for (let i = 0; same && i < count; i++) same = group[i] === rows[start + i];
    groups.push(same ? group : rows.slice(start, start + count));
  }
  return groups;
}

export function PlaybackRows({ timing, playing, offset, tapOffset, playback, onCursor, onFollow, children }: Props) {
  const { view } = useCreatorEnvironment();
  const { position, showTap } = useCreatorClockState(playing, offset, { intervalAt: timing.intervalAt, tapOffset });
  const { playingLine, followLine, singing, latest } = useMemo(
    () => timing.timeline.singingAt(position), [timing, position],
  );

  // Hold the last lit word through small backwards steps in the playback clock.
  const shown = useRef<Singing["latest"]>(null);
  const previous = shown.current;
  const liveWord = previous && latest && latest.start < previous.start && previous.start - position < 250
    ? previous : latest;

  useLayoutEffect(() => {
    shown.current = liveWord;
    const state = playback.current;
    state.showTap = showTap;
    state.followLine = followLine;
    const input = state.pendingTap;
    if (input === undefined) return;
    state.pendingTap = undefined;
    logCreatorTiming?.(view, "timing-key-render", {
      inputAtMs: view.performance.timeOrigin + input,
      renderDelayMs: view.performance.now() - input, positionMs: position,
    });
  });
  useLayoutEffect(() => () => { playback.current = {}; }, [playback]);
  // If both move in the same commit, let playback take precedence as before.
  useEffect(onCursor, [onCursor]);
  useEffect(() => onFollow(followLine), [followLine, onFollow]);

  // Each editor render supplies a new callback with the latest event handlers.
  // Reuse idle rows only across clock ticks between those renders.
  const idle = useMemo<RowGroup>(() => new Array(timing.rows.length), [children, timing]);
  const frame = { position, playingLine, liveWord };
  const rows = idle.slice();
  // Mark the rows that need a live render. Empty slots have no cached idle row.
  for (const index of singing) rows[index] = null;
  if (playingLine >= 0) rows[playingLine] = null;
  if (liveWord && liveWord.line < rows.length) rows[liveWord.line] = null;
  // Reading pieces can have their own bounds outside the line span.
  for (const index of timing.splitRows) {
    const { times } = timing.rows[index];
    if (position >= times[0] && position < times[times.length - 1]) rows[index] = null;
  }
  for (let index = 0; index < rows.length; index++) {
    if (rows[index]) continue;
    if (rows[index] === null) rows[index] = children(index, singing.has(index), frame);
    else rows[index] = idle[index] = children(index, false, frame);
  }
  const previousGroups = useRef<RowGroup[]>([]);
  const groups = groupRows(rows, previousGroups.current);
  useLayoutEffect(() => { previousGroups.current = groups; });
  return groups;
}
