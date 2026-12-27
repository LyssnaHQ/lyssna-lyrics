// Phonetic rules for words missing from the dictionary, in the original order.
// Adapted from Spicy Lyrics' GibberishTransform.ts. See gibberish.ts for attribution.
const substituteSounds = substitutions([
  ["ough", "o"],
  ["augh", "af"],
  ["ight", "ai"],
  ["ould", "u"],
  ["tion", "shun"],
  ["sion", "shun"],
  ["cious", "shus"],
  ["tious", "shus"],
  ["ious", "yus"],
  ["eous", "yus"],
  ["ture", "cha"],
  ["sure", "sha"],
  ["wh", "w"],
  ["ck", "k"],
  ["ph", "f"],
  ["gh", ""],
  ["kn", "n"],
  ["wr", "r"],
]);

// Only one of these endings can apply. Matching from the left picks
// the longer suffix first when one ending contains another.
const ENDINGS: Record<string, string> = {
  ness: "nes",
  ment: "men",
  able: "abo",
  ible: "ibo",
  ble: "bo",
  ple: "po",
  tle: "to",
  ful: "fo",
  ally: "ali",
  ously: "usli",
  ely: "li",
  ly: "li",
  ery: "ri",
  ary: "ari",
  ory: "ori",
  ity: "iti",
  ety: "eti",
  ier: "ia",
  er: "a",
  or: "a",
  ar: "a",
  our: "a",
  re: "a",
  ied: "id",
};
const ENDING = new RegExp("(?:" + Object.keys(ENDINGS).join("|") + ")$");

const substituteVowels = substitutions([
  ["eigh", "e"],
  ["ea", "e"],
  ["oo", "u"],
  ["ee", "i"],
  ["ie", "i"],
  ["ei", "e"],
  ["ou", "u"],
  ["oi", "oy"],
  ["au", "o"],
  ["aw", "o"],
  ["ow", "o"],
  ["ai", "e"],
]);

const DOUBLE_CONSONANT = /([bcdfghjklmnpqrstvwxyz])\1/g;
export function withoutDoubles(text: string) {
  // A global replacement starts at zero and resets lastIndex after a match.
  return DOUBLE_CONSONANT.test(text) ? text.replace(DOUBLE_CONSONANT, "$1") : text;
}

export function phoneticSpelling(text: string) {
  text = substituteSounds(text);
  if (text.endsWith("mb")) text = text.slice(0, -1);
  if (text.includes("mn")) text = text.replaceAll("mn", "n");
  if (text.includes("th")) text = text.replaceAll("th", "t");
  const ending = ENDING.exec(text);
  if (ending) text = text.slice(0, ending.index) + ENDINGS[ending[0]];
  // An earlier past-tense rule can expose a later ending.
  if (text.endsWith("ed")) {
    text = text.replace(/([aeiou])ted$/, "$1d")
      .replace(/([aeiou])ded$/, "$1d").replace(/([^aeiou])ed$/, "$1");
  }
  if (text.endsWith("ing")) text = text.slice(0, -1);
  text = substituteVowels(text);
  if (text.endsWith("ay")) text = text.slice(0, -2) + "e";
  text = withoutDoubles(text);
  return text.endsWith("e") ? text.replace(/([bcdfghjklmnpqrstvwxyz])e$/, "$1") : text;
}

// Patterns above contain only lowercase letters. Detect unchanged groups
// once, then apply matching rules in sequence, including newly exposed ones.
function substitutions(rules: [string, string][]) {
  const match = new RegExp(rules.map(([part]) => part).join("|"));
  return (text: string) => {
    if (!match.test(text)) return text;
    for (const [part, spelling] of rules) {
      if (text.includes(part)) text = text.replaceAll(part, spelling);
    }
    return text;
  };
}
