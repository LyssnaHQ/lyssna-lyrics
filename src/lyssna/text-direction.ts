const rtlLetter = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Script=Samaritan}\p{Script=Mandaic}]/u;

const LTR = 1, RTL = 2;
let classes: Uint32Array | undefined;

// Lyrics reuse a small alphabet. The low byte selects a slot, and the
// entire code point above two classification bits disambiguates collisions.
// Zero also describes the non-letter U+0000 in an unused slot.
function letterDirection(code: number, cache: Uint32Array) {
  const slot = code & 255;
  const entry = cache[slot];
  if ((entry >>> 2) === code) return entry & 3;
  const character = String.fromCodePoint(code);
  const kind = !/\p{L}/u.test(character) ? 0 : rtlLetter.test(character) ? RTL : LTR;
  cache[slot] = (code << 2) | kind;
  return kind;
}

export function lyricDirection(text: string, explicit?: "rtl" | "ltr"): "rtl" | "ltr" {
  if (explicit === "ltr") return "ltr";
  if (!rtlLetter.test(text)) return explicit === "rtl" && !/\p{L}/u.test(text) ? "rtl" : "ltr";
  const cache = classes ??= new Uint32Array(256);
  let ltr = 0;
  let rtl = 0;
  for (let i = 0; i < text.length;) {
    const code = text.codePointAt(i)!;
    i += code > 0xffff ? 2 : 1;
    const kind = letterDirection(code, cache);
    // Remaining code units bound the possible votes. Ties favor RTL.
    if (kind === RTL) {
      rtl++;
      if (explicit === "rtl" || rtl >= ltr + text.length - i) return "rtl";
    } else if (kind === LTR) {
      ltr++;
      if (!explicit && ltr > rtl + text.length - i) return "ltr";
    }
  }
  if (!rtl && !ltr) return explicit === "rtl" ? "rtl" : "ltr";
  return rtl >= ltr ? "rtl" : "ltr";
}

export function rightToLeftSong(lines: readonly { background: boolean; text: string; direction?: "rtl" | "ltr" }[]) {
  let lead = 0;
  let rtl = 0;
  for (const line of lines) {
    if (line.background || !line.text.trim()) continue;
    lead++;
    if (lyricDirection(line.text, line.direction) === "rtl") rtl++;
  }
  return lead > 0 && rtl * 2 >= lead;
}
