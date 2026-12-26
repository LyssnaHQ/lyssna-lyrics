let graphemes: Intl.Segmenter | undefined;

export function segmentGraphemes(text: string) {
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return graphemes.segment(text);
}
