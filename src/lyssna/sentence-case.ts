import type { Line } from "./types";

// Temporary offline vocabulary until the shared casing guide is available.
// Avoid ambiguous everyday words like apple, target and gap on their own.
const names = [
  "Spotify", "Lyssna", "Apple Music", "iPhone", "iPad", "iPod", "iTunes", "iCloud", "iMessage",
  "MacBook", "AirPods", "FaceTime", "YouTube", "Google", "Gmail", "Microsoft", "Netflix",
  "PlayStation", "Xbox", "Nintendo", "TikTok", "Instagram", "Snapchat", "Facebook", "WhatsApp",
  "Twitter", "Reddit", "SoundCloud", "PayPal", "eBay", "Uber", "Amazon", "Tesla", "BMW",
  "Mercedes", "Ferrari", "Lamborghini", "Porsche", "Toyota", "Honda", "Cadillac", "Rolls-Royce",
  "Nike", "Adidas", "Gucci", "Prada", "Chanel", "Rolex", "Louis Vuitton", "Dior", "Versace",
  "Balenciaga", "McDonald's", "Starbucks", "Coca-Cola", "Pepsi", "Hennessy",
  "New York", "Los Angeles", "Las Vegas", "San Francisco", "London", "Paris", "Tokyo",
  "California", "Hollywood", "Chicago", "Brooklyn", "Miami", "America", "USA", "UK", "NYC",
  "English", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
  "January", "February", "April", "August", "September", "October", "November", "December",
  "TV", "DJ", "VIP", "DVD", "CD", "GPS", "FBI", "CIA", "DNA", "ID", "OK",
];
const dictionary = new Map(names.map(name => [name.toLowerCase(), name]));
const maxWords = Math.max(...names.map(name => name.split(" ").length));
const token = /[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu;

function sentenceCase(text: string) {
  const words = [...text.matchAll(token)];
  const shouting = !/\p{Ll}/u.test(text) && /[A-Z]{2}/.test(text);
  let result = "";
  let at = 0;
  for (let i = 0; i < words.length; i++) {
    const start = words[i].index;
    const gap = text.slice(at, start);
    // A straight quote after a word closes speech. Only open a new
    // quotation after whitespace or introducing punctuation.
    const afterTitle = gap.startsWith(".") && /^(mr|mrs|ms|dr|prof|st|jr|sr)$/i.test(words[i - 1]?.[0] ?? "");
    const begins = !i || /[!?…“‘]|[\s:,(\[]["']/u.test(gap) || (!afterTitle && /\.(?=\s|["'”’])/u.test(gap));
    let end = start + words[i][0].length;
    let replacement: string | undefined;
    // Prefer the longest complete name. Preserve apostrophes and whitespace
    // exactly so timed syllables still start at the same UTF-16 offsets.
    for (let j = Math.min(words.length, i + maxWords) - 1; j >= i; j--) {
      const last = words[j].index + words[j][0].length;
      const phrase = text.slice(start, last);
      const key = phrase.toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ");
      const name = dictionary.get(key) ?? (key.endsWith("'s") ? dictionary.get(key.slice(0, -2)) : undefined);
      if (!name) continue;
      const letters = name.replace(/ /g, "");
      let n = 0;
      replacement = phrase.replace(/\S/g, char => {
        const letter = letters[n++];
        return letter === "'" ? char : letter ?? char.toLowerCase();
      });
      end = last;
      i = j;
      break;
    }
    if (!replacement) {
      const word = text.slice(start, end);
      replacement = shouting ? word.toLowerCase() : word;
      if (begins || /^i(?:['’](?:m|ve|d|ll)(?:['’]ve)?)?$/i.test(word))
        replacement = replacement.replace(/^\p{L}/u, letter => letter.toUpperCase());
    }
    result += gap + (replacement.length === end - start ? replacement : text.slice(start, end));
    at = end;
  }
  return result + text.slice(at);
}

export function sentenceCaseLine(line: Line): Line {
  const section = line.section?.replace(/(^|[\s-])\p{L}/gu, letter => letter.toUpperCase());
  if (!line.words.length) return { ...line, section, text: sentenceCase(line.text) };
  const raw = line.words.map(word => word.text).join("");
  const styled = sentenceCase(raw);
  let at = 0;
  const words = line.words.map(word => {
    const text = styled.slice(at, at + word.text.length);
    at += word.text.length;
    return text === word.text ? word : { ...word, text };
  });
  return { ...line, section, words, text: raw === line.text ? styled : sentenceCase(line.text) };
}
