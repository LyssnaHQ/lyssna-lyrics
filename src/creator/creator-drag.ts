import type { DragEvent as ReactDragEvent } from "react";
import type { CreatorLine, Cursor } from "./ttml-creator-model";
import { moveSpace, moveWord, moveWords, wordBounds } from "./word-placement";

export type LineDrag = { kind: "line"; line: number; selected: ReadonlySet<number>; sections: ReadonlySet<number> };
export type Drag = LineDrag | { kind: "heading"; line: number } | { kind: "word" | "space"; at: Cursor; group?: Cursor[] };

export const firstHalf = (event: ReactDragEvent, vertical: boolean) => {
  const box = event.currentTarget.getBoundingClientRect();
  return vertical
    ? event.clientY < box.top + box.height / 2
    : (event.clientX < box.left + box.width / 2) !== event.currentTarget.matches(":dir(rtl)");
};

export function moveDragged(lines: CreatorLine[], drag: { at: Cursor; group?: Cursor[] }, to: Cursor) {
  return drag.group ? moveWords(lines, drag.group, to) : moveWord(lines, drag.at, to);
}

// Drag keys have either a row or a row and unit before the drop position.
// Decode the one active target once, instead of building a key per button.
export function dropIndicator(drop: string) {
  if (!drop) return () => "";
  const [kind, row, unitOrSide, side] = drop.split(":");
  const line = Number(row);
  const unit = side ? Number(unitOrSide) : undefined;
  const css = " drop-" + (side ?? unitOrSide);
  return (type: string, index: number, word?: number) =>
    kind === type && line === index && unit === word ? css : "";
}

// Only mount drop handlers while dragging. Writing mode drops beside a
// whole word, while timing mode can drop between individual syllables.
export function wordTargets(
  lines: CreatorLine[],
  drag: Drag | null,
  over: (event: ReactDragEvent, key: string) => void,
  land: (event: ReactDragEvent, next: CreatorLine[]) => void,
) {
  if (drag?.kind !== "word" && drag?.kind !== "space") return;
  return (at: Cursor, kind: "gap" | "chip" | "unit") => {
    const { line, unit } = at;
    if (drag.kind === "space") {
      if (kind !== "chip" || !lines[line].units[unit].joined) return;
      return {
        onDragOver(event: ReactDragEvent) {
          if (drag.at.line === line) over(event, `unit:${line}:${unit}:space`);
        },
        onDrop: (event: ReactDragEvent) => land(event, moveSpace(lines, drag.at, at)),
      };
    }
    if (kind === "gap") return {
      onDragOver: (event: ReactDragEvent) => over(event, `gap:${line}:${unit}:word`),
      onDrop: (event: ReactDragEvent) => land(event, moveDragged(lines, drag, at)),
    };
    return {
      onDragOver: (event: ReactDragEvent) => over(event, `unit:${line}:${unit}:${firstHalf(event, false) ? "before" : "after"}`),
      onDrop(event: ReactDragEvent) {
        const bounds = kind === "chip" ? wordBounds(lines[line].units, unit) : undefined;
        const before = firstHalf(event, false);
        const index = before ? bounds?.start ?? unit : bounds?.end ?? unit + 1;
        land(event, moveDragged(lines, drag, { line, unit: index }));
      },
    };
  };
}
