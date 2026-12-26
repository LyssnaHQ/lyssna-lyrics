let graphemes: Intl.Segmenter | undefined;

// Each code unit in these ranges is a full grapheme when surrounded only by
// other members. Leave marks, joiners, jamo, surrogate pairs and CRLF to Intl.
const SIMPLE = /^[\x20-\x7e\xa0-\u02ff\u0370-\u0482\u1e00-\u1fff\u2010-\u2027\u3041-\u3096\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3]*$/;

export function graphemeSegments(text: string) {
  if (SIMPLE.test(text)) return text;
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return graphemes.segment(text);
}

export function splitGraphemes(text: string): string[] {
  const parts = graphemeSegments(text);
  return typeof parts === "string" ? text.split("") : Array.from(parts, part => part.segment);
}
