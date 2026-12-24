const rtlLetter = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}\p{Script=Samaritan}\p{Script=Mandaic}]/u;

export function lyricDirection(text: string, explicit?: "rtl" | "ltr"): "rtl" | "ltr" {
  const letters = text.match(/\p{L}/gu) ?? [];
  const rtl = letters.filter(letter => rtlLetter.test(letter)).length;
  if (explicit === "rtl" && letters.length && !rtl) return "ltr";
  return explicit ?? (rtl && rtl * 2 >= letters.length ? "rtl" : "ltr");
}

export function rightToLeftSong(lines: readonly { background: boolean; text: string; direction?: "rtl" | "ltr" }[]) {
  const lead = lines.filter(line => !line.background && line.text.trim());
  return lead.length > 0 && lead.filter(line => lyricDirection(line.text, line.direction) === "rtl").length * 2 >= lead.length;
}
