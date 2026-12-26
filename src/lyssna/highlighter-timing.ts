import type { Line } from "./types";

export interface Piece {
  text: string;
  start_ms: number;
  end_ms: number;
  sungEnd?: number;
}

function markerPiece(text: string, start_ms: number, end_ms: number, next?: number): Piece {
  const piece: Piece = { text, start_ms, end_ms };
  if (next === undefined || next <= start_ms || end_ms - next > 85 || next - end_ms > 45) return piece;
  const end = Math.min(end_ms, next);
  const handoff = end - Math.min(42, (end - start_ms) * 0.2);
  if (handoff < end_ms) {
    piece.sungEnd = end_ms;
    piece.end_ms = handoff;
  }
  return piece;
}

export function nextMarkerStarts(lines: readonly Line[]) {
  let lead: number | undefined;
  let backing: number | undefined;
  const starts = new Array<number | undefined>(lines.length);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const start = line.words[0]?.start_ms ?? line.start_ms;
    starts[i] = line.background ? backing : lead;
    if (line.background) backing = start;
    else lead = start;
  }
  return starts;
}

/** The stretches of a line the marker covers one after another. */
export function highlighterPieces(line: Line, followingStart?: number): Piece[] {
  if (line.words.length) {
    // Store spaces after words so they mark where a word group can wrap.
    const pieces = new Array<Piece>(line.words.length);
    for (let i = 0; i < line.words.length; i++) {
      const { text, start_ms, end_ms } = line.words[i];
      const trimmed = text.trimStart();
      if (i && text !== trimmed) pieces[i - 1].text += text.slice(0, text.length - trimmed.length);
      pieces[i] = markerPiece(trimmed, start_ms, end_ms, line.words[i + 1]?.start_ms ?? followingStart);
    }
    return pieces;
  }
  const words = line.text.match(/\S+\s*/g) ?? [];
  let total = 0;
  const weights = words.map((word) => {
    const weight = word.trimEnd().replace(/[^\p{L}\p{N}]/gu, "").length || 1;
    total += weight;
    return weight;
  });
  const span = Math.max(0, line.end_ms - line.start_ms);
  let at = line.start_ms;
  return words.map((text, index) => {
    const start_ms = at;
    at += (span * weights[index]) / total;
    return markerPiece(text, start_ms, at, index < words.length - 1 ? at : followingStart);
  });
}

/** How much of a piece the marker covers at `time`, 0 to 1. */
export function inkAt(piece: Piece, time: number, end = piece.end_ms) {
  if (time <= piece.start_ms) return 0;
  if (time >= end) return 1;
  return (time - piece.start_ms) / Math.max(1, end - piece.start_ms);
}
