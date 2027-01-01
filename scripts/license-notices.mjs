import { readFileSync } from "node:fs";

// Optional assets are loaded by pinned URL and digest. Keep their notices
// alongside the vendored sources so a build needn't install the assets.
const files = [
  "vendor/country-flag-icons-1.6.20/LICENSE",
  "vendor/emojibase-data-18.0.0/LICENSE",
  "vendor/kawarp-core-1.4.0/LICENSE",
  "vendor/transliteration-2.7.0/LICENSE",
  "vendor/dictionary-en-4.0.0/LICENSE",
  "vendor/nspell-2.1.5/LICENSE",
  "vendor/openh264-kmp-1.0.1-fixed.2.7.0/LICENSE",
  "vendor/compromise-speech/LICENSE",
  "src/fonts/Inter-OFL.txt",
  "src/fonts/Vazirmatn-OFL.txt",
  "src/fonts/NotoSansCJK-OFL.txt",
  "src/fonts/Metropolis-Unlicense.txt",
  "src/fonts/Adobe-Blank-OFL.txt",
];

const read = path => readFileSync(path, "utf8").trim().replaceAll("\r\n", "\n");

// Only share identical terms, allowing different line wrapping. Keep each
// package heading, copyright and preamble together above the common text.
function groupTerms(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const start = entry.search(/^(?:Permission is hereby granted,|-+\nSIL OPEN FONT LICENSE )/m);
    const terms = start < 0 ? "" : entry.slice(start);
    const key = terms.replace(/\s+/g, " ");
    if (!groups.has(key)) groups.set(key, { terms, notices: [] });
    groups.get(key).notices.push(start < 0 ? entry : entry.slice(0, start).trimEnd());
  }
  return [...groups.values()].map(({ terms, notices }) => [...notices, terms].join("\n\n").trimEnd());
}

export function licenseHeader() {
  const licenses = files.map(path => path + "\n" + read(path));
  const wrapped = read("crates/wrapped-audio/THIRD_PARTY_LICENSES.txt");
  const crates = wrapped.split(/\n+(?=[\w-]+ \d+\.\d+\.\d+ \([A-Z-]+\)\n)/);
  // Keep the two different licenses in Lucide's combined notice together.
  const sections = [
    read("docs/THIRD_PARTY_NOTICES.md"),
    read("vendor/lucide-react-1.76.0/LICENSE"),
    ...groupTerms([...licenses, ...crates]),
  ];
  const text = sections.join("\n\n");
  // Keep the notices together and readable. Fall back to line comments
  // if a future license contains a literal block-comment terminator.
  if (text.includes("*/")) return text.split(/\r\n?|[\n\u2028\u2029]/).map(line => "// " + line).join("\n");
  return "/*!\n" + text + "\n*/";
}
