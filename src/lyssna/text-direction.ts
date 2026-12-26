const rtlLetter = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Script=Samaritan}\p{Script=Mandaic}]/u;

export function lyricDirection(text: string, explicit?: "rtl" | "ltr"): "rtl" | "ltr" {
  if (explicit === "ltr") return "ltr";
  // Most lines contain no RTL script. Avoid allocating a list of letters.
  if (!explicit && !rtlLetter.test(text)) return "ltr";
  let letters = 0;
  let rtl = 0;
  for (const character of text) {
    if (!/\p{L}/u.test(character)) continue;
    letters++;
    if (rtlLetter.test(character)) rtl++;
  }
  if (explicit === "rtl") return letters && !rtl ? "ltr" : "rtl";
  return rtl && rtl * 2 >= letters ? "rtl" : "ltr";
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
