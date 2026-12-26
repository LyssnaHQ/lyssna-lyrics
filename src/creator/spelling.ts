// English suggestions adapted from nspell 2.1.5. See vendor/nspell-2.1.5/LICENSE.
import { readDictionary, type EnglishDictionary } from "./spelling-dictionary";

const keyboard = "qwertzuop yxcvbnm qaw say wse dsx sy edr fdc dx rft gfv fc tgz hgb gv zhu jhn hb uji kjm jn iko lkm";

function casing(word: string) {
  function uniform(text: string) {
    return text === text.toLowerCase() ? "lower" : text === text.toUpperCase() ? "upper" : null;
  }
  const first = uniform(word.charAt(0));
  if (word.length < 2) return first;
  const rest = uniform(word.slice(1));
  return first === rest ? first : first === "upper" && rest === "lower" ? "sentence" : null;
}

function toggleFirst(text: string) {
  const c = text[0];
  return (c.toLowerCase() === c ? c.toUpperCase() : c.toLowerCase()) + text.slice(1);
}

function exact(dict: EnglishDictionary, word: string) {
  const flags = dict.data.get(word);
  if (flags !== undefined) return flags.includes(dict.onlyCompound) ? undefined : flags;
  // The English compound patterns only cover numeric ordinals.
  if (word.length >= dict.minCompound && /[0-9]/.test(word)) {
    for (const pattern of dict.compoundRules) if (pattern.test(word)) return "";
  }
}

function lookup(dict: EnglishDictionary, word: string) {
  const flags = exact(dict, word);
  if (flags !== undefined || !/[A-Z]/.test(word)) return flags;
  if (!/[a-z]/.test(word)) {
    const sentence = exact(dict, word[0] + word.slice(1).toLowerCase());
    if (sentence !== undefined) return sentence;
  }
  return exact(dict, word.toLowerCase());
}

type Visit = (candidate: string) => void;

// Prefer dictionary substitutions, neighboring keys and doubled letters.
function preferredEdits(dict: EnglishDictionary, word: string, visit: Visit) {
  for (const [from, to] of dict.replacements) {
    // Repeated occurrences add weight to the same first replacement.
    for (let i = word.indexOf(from); i >= 0; i = word.indexOf(from, i + 1)) visit(word.replace(from, to));
  }
  const groups = keyboard.split(" ");
  for (let i = 0; i < word.length; i++) {
    const key = word[i].toLowerCase();
    let seen = key;
    for (const row of groups) {
      if (!row.includes(key)) continue;
      for (const c of row) {
        if (seen.includes(c)) continue;
        seen += c;
        visit(word.slice(0, i) + (key === word[i] ? c : c.toUpperCase()) + word.slice(i + 1));
      }
    }
  }
  const doubled = [""];
  for (let i = 0; i < word.length; i++) {
    const replacement = word[i] === word[i + 1] ? "" : word[i] + word[i];
    const count = doubled.length;
    for (let j = 0; j < count; j++) {
      if (j <= 4) doubled.push(doubled[j] + replacement);
      doubled[j] += word[i];
    }
  }
  for (const candidate of doubled) visit(candidate);
}

// Keep edit order stable. A second pass searches the first batch with a hit.
function edits(word: string, letters: string, visit: Visit, filter?: EnglishDictionary["filter"]) {
  const [start, end] = filter ? filter.range(word) : [0, word.length];
  if (start > end) return;
  const sentence = casing(word) === "sentence";
  let upper = start > 0 && word[start - 1] !== word[start - 1].toLowerCase();
  for (let i = start; i <= end; i++) {
    const before = word.slice(0, i);
    const rest = word.slice(i);
    const after = word.slice(i + 1);
    const c = word.charAt(i);
    if (c) upper = c !== c.toLowerCase();
    if (after && upper !== (after[0] !== after[0].toLowerCase())) {
      visit(before + toggleFirst(after));
      visit(before + toggleFirst(after[0]) + toggleFirst(c) + after.slice(1));
    }
    visit(before + after);
    if (after) visit(before + after[0] + c + after.slice(1));
    const insert = filter ? filter.allowed(word, i, i) : -1;
    const replace = filter ? filter.allowed(word, i, i + 1) : -1;
    for (let j = 0; j < letters.length; j++) {
      const bit = 1 << (letters.charCodeAt(j) & 31);
      if (!((insert | replace) & bit)) continue;
      const letter = letters[j];
      const replacement = upper ? letter.toUpperCase() : letter;
      if (!sentence && replacement !== letter) {
        if (insert & bit) visit(before + letter + rest);
        if (replace & bit) visit(before + letter + after);
      }
      if (insert & bit) visit(before + replacement + rest);
      if (replace & bit) visit(before + replacement + after);
    }
  }
}

function suggest(dict: EnglishDictionary, text: string) {
  let word = text.trim();
  for (const [pattern, to] of dict.conversions) word = word.replace(pattern, to);
  if (!word || lookup(dict, word) !== undefined) return [];

  const style = casing(word);
  const limit = Math.max(15 - word.length, 3) ** 3;
  const batch = Math.max((10 - word.length) ** 3, 1);
  const capacity = Math.ceil(limit / batch) * batch;
  const first: string[] = [];
  const weights = new Map<string, number>();
  const choices: string[] = [];
  // Numeric compound forms have no index entry.
  const filter = /[0-9]/.test(word) ? undefined : dict.filter;
  let bonus = 10;
  let collect = true;
  function visit(candidate: string) {
    const weight = weights.get(candidate);
    if (weight !== undefined) {
      if (weight) weights.set(candidate, weight + 1);
      return;
    }
    // Retain only misses needed for the second pass. Duplicate edits count
    // towards the search limit and must keep their original positions.
    if (collect && first.length < capacity) first.push(candidate);
    const flags = lookup(dict, candidate);
    if (flags === undefined) return;
    const eligible = !flags.includes(dict.noSuggest);
    if (eligible) choices.push(candidate);
    weights.set(candidate, eligible ? bonus + 1 : 0);
  }

  preferredEdits(dict, word, visit);
  bonus = 0;
  function search(variant: string) {
    // Once a match or a full batch has been collected, we no longer
    // need misses in edit order. Prune the remaining case variants.
    const prune = choices.length || first.length >= capacity;
    if (prune) collect = false;
    edits(variant, dict.letters, visit, prune ? filter : undefined);
  }
  search(word);
  if (word === word.toLowerCase() || style === null) search(word[0].toUpperCase() + word.slice(1).toLowerCase());
  if (word !== word.toUpperCase()) search(word.toUpperCase());

  collect = false;
  for (let start = 0; !choices.length && start < first.length; start += batch) {
    const end = Math.min(start + batch, first.length);
    for (let i = start; i < end; i++) edits(first[i], dict.letters, visit, filter);
  }

  choices.sort((a, b) => weights.get(b)! - weights.get(a)!
    || Number(casing(b) === style) - Number(casing(a) === style)
    || a.localeCompare(b));
  const seen = new Set<string>();
  return choices.filter(choice => {
    const lower = choice.toLowerCase();
    if (seen.has(lower)) return false;
    seen.add(lower);
    return true;
  });
}

export async function buildSpelling(rules: string, words: string) {
  const dictionary = await readDictionary(rules, words);
  return { suggest: (word: string) => suggest(dictionary, word) };
}
