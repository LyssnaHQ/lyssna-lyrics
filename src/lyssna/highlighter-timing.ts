import type { Line } from "./types";

export interface Piece {
  text: string;
  start_ms: number;
  end_ms: number;
  sungEnd?: number;
}

function finishBeforeNext(piece: Piece, next?: number) {
  if (next === undefined || next <= piece.start_ms || piece.end_ms - next > 85 || next - piece.end_ms > 45) return piece;
  const end = Math.min(piece.end_ms, next);
  const handoff = end - Math.min(42, (end - piece.start_ms) * 0.2);
  return handoff < piece.end_ms ? { ...piece, end_ms: handoff, sungEnd: piece.end_ms } : piece;
}

export function nextMarkerStarts(lines: readonly Line[]) {
  let lead: number | undefined;
  let backing: number | undefined;
  return [...lines].reverse().map((line) => {
    const start = line.words[0]?.start_ms ?? line.start_ms;
    const next = line.background ? backing : lead;
    if (line.background) backing = start;
    else lead = start;
    return next;
  }).reverse();
}

/** The stretches of a line the marker covers one after another. */
export function highlighterPieces(line: Line, followingStart?: number): Piece[] {
  if (line.words.length) {
    // Store spaces after words so they mark where a word group can wrap.
    const pieces = line.words.map(({ text, start_ms, end_ms }) => ({
      text,
      start_ms,
      end_ms,
    }));
    pieces.forEach((piece, index) => {
      const space = piece.text.match(/^\s+/)?.[0];
      if (!space) return;
      if (index) pieces[index - 1].text += space;
      piece.text = piece.text.slice(space.length);
    });
    return pieces.map((piece, index) => finishBeforeNext(piece, pieces[index + 1]?.start_ms ?? followingStart));
  }
  const words = line.text.match(/\S+\s*/g) ?? [];
  const weights = words.map(
    (word) => word.replace(/[^\p{L}\p{N}]/gu, "").length || 1,
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = Math.max(0, line.end_ms - line.start_ms);
  let at = line.start_ms;
  return words.map((text, index) => {
    const start_ms = at;
    at += (span * weights[index]) / total;
    return finishBeforeNext({ text, start_ms, end_ms: at }, index < words.length - 1 ? at : followingStart);
  });
}

/** How much of a piece the marker covers at `time`, 0 to 1. */
export function inkAt(piece: Piece, time: number, end = piece.end_ms) {
  if (time <= piece.start_ms) return 0;
  if (time >= end) return 1;
  return (time - piece.start_ms) / Math.max(1, end - piece.start_ms);
}
