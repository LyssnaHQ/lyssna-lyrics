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

export function timestamp(value: string | null): number | undefined {
  value = value?.trim() || null;
  if (!value) return;
  const unit = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(value);
  if (unit) {
    const factors = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
    const time = Number(unit[1]) * factors[(unit[2] as keyof typeof factors) || "s"];
    return time <= 604_800_000 ? Math.round(time) : undefined;
  }
  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)$/.exec(value);
  if (clock) {
    const time = (Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000;
    return time <= 604_800_000 ? Math.round(time) : undefined;
  }
}
