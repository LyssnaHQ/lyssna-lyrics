import { timestamp, ttmlElements } from "./ttml-document";

// Numeric bounds delimit the key even when the word itself contains colons.
function wordKey(start: number | undefined, end: number | undefined, text: string) {
  return start + ":" + end + ":" + text;
}

export function replaceLocalTtmlWords(text: string, edits: { start: number; end: number; before: string; after: string }[]) {
  const xml = new DOMParser().parseFromString(text, "application/xml");
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (!body) return;
  const words = new Set<string>();
  const targets = new Map<string, Element | null>();
  for (const { start, end, before } of edits) {
    words.add(before);
    targets.set(wordKey(start, end, before), null);
  }
  // A repeated request or ambiguous source span needs a full rewrite.
  if (targets.size !== edits.length) return;
  const spans = body.getElementsByTagNameNS("*", "span");
  for (let i = 0, count = spans.length; i < count; i++) {
    const span = spans[i];
    if (span.childElementCount) continue;
    const text = span.textContent!.trim();
    if (!words.has(text)) continue;
    const key = wordKey(timestamp(span.getAttribute("begin")), timestamp(span.getAttribute("end")), text);
    const match = targets.get(key);
    if (match) return;
    if (match === null) targets.set(key, span);
  }
  for (const edit of edits) {
    const span = targets.get(wordKey(edit.start, edit.end, edit.before));
    if (!span) return;
    span.textContent = span.textContent!.replace(edit.before, () => edit.after);
  }
  return new XMLSerializer().serializeToString(xml);
}

function wordTimes(paragraph: Element) {
  const times = [];
  for (const span of paragraph.querySelectorAll("span[begin][end]")) {
    times.push(timestamp(span.getAttribute("begin")), timestamp(span.getAttribute("end")));
  }
  return times.join(",");
}

export function preserveLocalTtmlBounds(original: string, rewritten: string) {
  const parser = new DOMParser();
  const source = parser.parseFromString(original, "application/xml").getElementsByTagNameNS("*", "body")[0];
  const xml = parser.parseFromString(rewritten, "application/xml");
  const body = xml.getElementsByTagNameNS("*", "body")[0];
  if (!source || !body) return rewritten;
  const sourceBounds = new Map<string, Element | null>();
  for (const paragraph of ttmlElements(source, "p")) {
    const key = wordTimes(paragraph);
    if (key) sourceBounds.set(key, sourceBounds.has(key) ? null : paragraph);
  }
  const paragraphs = ttmlElements(body, "p");
  const updatedSections = new Set<Element>();
  for (const paragraph of paragraphs) {
    const previous = sourceBounds.get(wordTimes(paragraph));
    if (!previous) continue;
    for (const attribute of ["begin", "end"]) {
      const value = previous.getAttribute(attribute);
      const time = timestamp(value);
      if (value === null || time === undefined || time === timestamp(paragraph.getAttribute(attribute))) continue;
      paragraph.setAttribute(attribute, value);
      if (paragraph.parentElement) updatedSections.add(paragraph.parentElement);
    }
  }
  for (const section of updatedSections) {
    const children = section.children;
    let start = Infinity;
    let end = -Infinity;
    for (let i = 0, count = children.length; i < count; i++) {
      const child = children[i];
      start = Math.min(start, timestamp(child.getAttribute("begin"))!);
      end = Math.max(end, timestamp(child.getAttribute("end"))!);
    }
    section.setAttribute("begin", start + "ms");
    section.setAttribute("end", end + "ms");
  }
  const duration = source.getAttribute("dur");
  const durationMs = timestamp(duration);
  if (duration !== null && durationMs !== undefined &&
      paragraphs.every(paragraph => (timestamp(paragraph.getAttribute("end")) ?? Infinity) <= durationMs)) {
    body.setAttribute("dur", duration);
  }
  return new XMLSerializer().serializeToString(xml);
}
