export function readTtmlDocument(text: string) {
  if (/<!DOCTYPE/i.test(text)) throw new Error("TTML document types are unsupported.");
  const xml = new DOMParser().parseFromString(text, "application/xml");
  if (xml.documentElement.localName !== "tt" || xml.querySelector("parsererror")) {
    throw new Error("Choose a valid TTML lyrics file.");
  }
  return xml;
}

// Snapshot a live collection once, before reading or updating the document.
export function ttmlElements(root: Document | Element, name: string, namespace = "*") {
  const nodes = root.getElementsByTagNameNS(namespace, name);
  const elements = new Array<Element>(nodes.length);
  for (let i = 0; i < elements.length; i++) elements[i] = nodes[i];
  return elements;
}

// For short, already validated digit runs, avoid copying a substring.
function digits(text: string, start: number, end: number) {
  let value = 0;
  for (let i = start; i < end; i++) value = value * 10 + text.charCodeAt(i) - 48;
  return value;
}

export function timestamp(value: string | null): number | undefined {
  value = value?.trim() || null;
  if (!value) return;
  // Integer milliseconds and the m:ss.mmm or mm:ss.mmm clocks are exact.
  const end = value.length;
  if (end >= 3 && end <= 11 && value[end - 2] === "m" && /^\d+ms$/.test(value)) {
    const time = digits(value, 0, end - 2);
    return time <= 604_800_000 ? time : undefined;
  }
  if ((end === 8 || end === 9) && value[end - 7] === ":" && /^\d{1,2}:\d\d\.\d{3}$/.test(value)) {
    return digits(value, 0, end - 7) * 60_000 + digits(value, end - 6, end - 4) * 1000 + digits(value, end - 3, end);
  }
  const unit = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(value);
  if (unit) {
    const suffix = unit[2];
    const scale = suffix === "ms" ? 1 : suffix === "m" ? 60_000 : suffix === "h" ? 3_600_000 : 1000;
    const time = Number(unit[1]) * scale;
    return time <= 604_800_000 ? Math.round(time) : undefined;
  }
  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(value);
  if (clock) {
    const time = (Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000;
    return time <= 604_800_000 ? Math.round(time) : undefined;
  }
}
