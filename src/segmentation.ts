let graphemes: Intl.Segmenter | undefined;

// These ranges contain standalone code units, including common punctuation
// around CJK and unpointed Hebrew and Arabic text. Any other character
// sends the whole string to Intl, including marks, joiners and surrogates.
const NEEDS_SEGMENTER = /[^\x20-\x7e\xa0-\u02ff\u0370-\u0482\u048a-\u058f\u05d0-\u05f4\u060c\u061b\u061f-\u064a\u0660-\u066f\u0671-\u06d3\u06f0-\u06ff\u1e00-\u200b\u200e-\u20cf\u3000-\u3029\u3030-\u3096\u309b-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff01-\uff9d]/;

export function graphemeSegments(text: string) {
  if (!NEEDS_SEGMENTER.test(text)) return text;
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return graphemes.segment(text);
}

export function splitGraphemes(text: string): string[] {
  if (typeof Intl.Segmenter !== "function") return Array.from(text);
  const parts = graphemeSegments(text);
  return typeof parts === "string" ? text.split("") : Array.from(parts, part => part.segment);
}
