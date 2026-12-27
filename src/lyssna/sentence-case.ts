import { joinText } from "./word-groups";
import type { Line } from "./types";
import { capitalGuide } from "./capital-guide";

// Judge the sync as a whole. A quiet backing vocal or an all-caps hook
// shouldn't cause us to restyle a songwriter's existing capitalization.
export function needsSentenceCase(lines: Line[]) {
  const upperStarts: string[] = [];
  let lowerStarts = 0;
  let hasLower = false;
  const hasLead = lines.some(line => !line.background || line.standaloneBackground);
  for (const line of lines) {
    if (hasLead && line.background && !line.standaloneBackground) continue;
    const first = line.text.match(/[\p{Lu}\p{Lt}\p{Ll}]/u)?.[0];
    if (!first) continue;
    if (/\p{Ll}/u.test(first)) lowerStarts++;
    else upperStarts.push(line.text);
    hasLower ||= lowerStarts > 0 || /\p{Ll}/u.test(line.text);
  }
  if (lowerStarts >= upperStarts.length) return lowerStarts > upperStarts.length;
  if (!hasLower) return true;

  // Only uppercase starts can count as title lines. Stop once a strict
  // majority is either guaranteed or out of reach.
  const pattern = capitalGuide().pattern;
  const half = (upperStarts.length + lowerStarts) / 2;
  let titles = 0;
  for (let i = 0; i < upperStarts.length; i++) {
    if (titles + upperStarts.length - i <= half) break;
    if (isTitleLine(upperStarts[i], pattern) && ++titles > half) return true;
  }
  return false;
}

function isTitleLine(text: string, pattern: RegExp) {
  let count = 0;
  for (const word of text.matchAll(pattern)) {
    if (!/^\p{Lu}/u.test(word[0])) return false;
    count++;
  }
  return count > 3;
}

function sentenceCase(text: string) {
  const guide = capitalGuide();
  const words = [...text.matchAll(guide.pattern)];
  let capitals = 0;
  const keys = words.map(word => {
    if (words.length > 3 && /^\p{Lu}/u.test(word[0])) capitals++;
    return guide.fold(word[0]);
  });
  const shouting = !/\p{Ll}/u.test(text) && /[A-Z]{2}/.test(text);
  const titleCase = capitals > words.length * .6;
  let result = "";
  let at = 0;
  for (let i = 0; i < words.length; i++) {
    const start = words[i].index;
    const gap = text.slice(at, start);
    const afterTitle = gap.startsWith(".") && /^(mr|mrs|ms|dr|prof|st|jr|sr)$/i.test(words[i - 1]?.[0] ?? "");
    // Leading apostrophes in 'til, 'cause, 'em, etc. aren't opening quotes.
    // A matching closing quote must also be outside a word (e.g. "don't").
    const elision = /^(?:til|till|cause|cuz|cos|em|bout|round|fore|cept|tis|twas|tween|neath|gainst|nuff|scuse|sup|n)$/u.test(keys[i]);
    const singleQuote = !elision && /[\s:,(\[]['‘]$/u.test(gap) &&
      /['’](?![\p{L}\p{M}\p{N}])/u.test(text.slice(start + words[i][0].length));
    const begins = !i || singleQuote || /[!?…“]|[\s:,(\[]"/u.test(gap) ||
      (!afterTitle && /\.(?=\s|["'”’])/u.test(gap));
    const end = start + words[i][0].length;
    let run = 1;
    let key = keys[i];
    while (run < guide.maxWords && i + run < words.length && guide.mayContinue(key)) {
      const prev = words[i + run - 1];
      if (!/^\s+$/u.test(text.slice(prev.index + prev[0].length, words[i + run].index))) break;
      key += " " + keys[i + run++];
    }
    // Longest whitespace-separated phrase wins. Apply casing one token at a
    // time so spacing, apostrophes and timed syllable offsets remain intact.
    let name: string | undefined;
    for (; run > 0; run--) {
      name = guide.terms[key];
      if (name) break;
      if (guide.ambiguous[key]) {
        if (!begins && !titleCase && !shouting && /^\p{Lu}/u.test(words[i][0])) name = guide.ambiguous[key];
        break;
      }
      for (const suffix of guide.possessives) {
        if (!keys[i + run - 1].endsWith(suffix)) continue;
        const stem = guide.terms[key.slice(0, -suffix.length)];
        if (stem) { name = stem + suffix; break; }
      }
      if (name) break;
      if (run > 1) key = key.slice(0, -1 - keys[i + run - 1].length);
    }
    if (!begins && elision && /['‘’]$/u.test(gap)) name = undefined;
    const parts = name?.split(" ");
    if (parts?.length === run && run > 0) {
      for (const part of parts) {
        const word = words[i++];
        const original = word[0];
        const styled = part.includes("'") ? part.replace(/./gu, (ch, offset) =>
          ch === "'" && guide.apostrophes.includes(original[offset]) ? original[offset] : ch) : part;
        result += text.slice(at, word.index) + (styled.length === original.length ? styled : original);
        at = word.index + original.length;
      }
      i--;
      continue;
    }
    const word = words[i][0];
    let replacement = shouting || titleCase ? word.toLowerCase() : word;
    if (begins) replacement = replacement.replace(/^\p{L}/u, letter => letter.toUpperCase());
    result += gap + (replacement.length === word.length ? replacement : word);
    at = end;
  }
  return result + text.slice(at);
}

export function sentenceCaseLine(line: Line): Line {
  const section = line.section?.replace(/(^|[\s-])\p{L}/gu, letter => letter.toUpperCase());
  if (!line.words.length) return { ...line, section, text: sentenceCase(line.text) };
  const raw = joinText(line.words);
  const styled = sentenceCase(raw);
  let at = 0;
  const words = line.words.map(word => {
    const text = styled.slice(at, at + word.text.length);
    at += word.text.length;
    return text === word.text ? word : { ...word, text };
  });
  return { ...line, section, words, text: raw === line.text ? styled : sentenceCase(line.text) };
}
