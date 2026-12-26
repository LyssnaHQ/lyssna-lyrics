import { letterIndex } from "./spelling-letters";

// English subset of nspell 2.1.5. See vendor/nspell-2.1.5/LICENSE.
// The two inputs are digest-pinned to dictionary-en 4.0.0 in review-field.
// Its flags are single characters, with no continuation or escaped slashes.
type Affix = {
  prefix: boolean;
  combine: boolean;
  entries: { match?: RegExp; strip: number; add: string }[];
};

function parseRules(source: string) {
  const rules = new Map<string, Affix>();
  const compounds: string[] = [];
  const parts = new Map<string, string[]>();
  const replacements: [string, string][] = [];
  const conversions: [RegExp, string][] = [];
  let letters = "", onlyCompound = "", noSuggest = "", minCompound = 3;

  for (const line of source.split("\n")) {
    const [kind, code, from, to, condition] = line.trim().split(/\s+/);
    if (kind === "PFX" || kind === "SFX") {
      const prefix = kind === "PFX";
      if (!condition) {
        rules.set(code, { prefix, combine: from === "Y", entries: [] });
      } else {
        const match = condition === "." ? undefined : new RegExp(prefix ? "^" + condition : condition + "$");
        // Every strip in this dictionary is a literal covered by its condition.
        rules.get(code)!.entries.push({ match, strip: from === "0" ? 0 : from.length, add: to === "0" ? "" : to });
      }
    } else if (kind === "TRY") {
      letters = code.replace(/[A-Z]/g, "");
      for (const c of "etaoinshrdlcumwfgypbvkjxqz") if (!letters.includes(c)) letters += c;
    } else if (kind === "ICONV" && from) conversions.push([new RegExp(code, "g"), from]);
    else if (kind === "REP" && from) replacements.push([code, from]);
    else if (kind === "NOSUGGEST") noSuggest = code;
    else if (kind === "ONLYINCOMPOUND") onlyCompound = code;
    else if (kind === "COMPOUNDMIN") minCompound = Number(code);
    else if (kind === "COMPOUNDRULE" && !/^\d+$/.test(code)) {
      compounds.push(code);
      for (const c of code) parts.set(c, []);
    }
  }
  return { rules, compounds, parts, letters, replacements, conversions, noSuggest, onlyCompound, minCompound };
}

function yieldForInput() {
  const scheduler = (globalThis as { scheduler?: { yield?(): Promise<void> } }).scheduler;
  return scheduler?.yield?.() ?? new Promise<void>(resolve => setTimeout(resolve, 0));
}

export async function readDictionary(source: string, words: string) {
  const { rules, compounds, parts, ...settings } = parseRules(source);
  // Store flags together. An empty string is a valid inflection with no flags.
  const data = new Map<string, string>();
  const { add: indexWord, allowed } = letterIndex();
  function expand(word: string, rule: Affix, flags: string, next: number) {
    for (const { match, strip, add } of rule.entries) {
      if (match && !match.test(word)) continue;
      const form = rule.prefix ? add + word.slice(strip) : (strip ? word.slice(0, -strip) : word) + add;
      if (!data.has(form)) {
        data.set(form, "");
        indexWord(form);
      }
      // Combine at most one prefix with one suffix, in dictionary order.
      if (rule.combine) {
        for (let i = next; i < flags.length; i++) {
          const other = rules.get(flags[i]);
          if (other?.combine && other.prefix !== rule.prefix) expand(form, other, flags, flags.length);
        }
      }
    }
  }

  let start = words.indexOf("\n") + 1;
  let deadline = performance.now() + 4;
  let checkpoint = start + 4096;
  while (start < words.length) {
    const newline = words.indexOf("\n", start);
    const line = words.slice(start, newline < 0 ? words.length : newline).trim();
    start = newline < 0 ? words.length : newline + 1;
    if (!line) continue;
    const slash = line.indexOf("/");
    const word = slash < 0 ? line : line.slice(0, slash);
    const flags = slash < 0 ? "" : line.slice(slash + 1);
    indexWord(word);
    data.set(word, (data.get(word) ?? "") + flags);
    for (let i = 0; i < flags.length; i++) {
      const code = flags[i];
      parts.get(code)?.push(word);
      const rule = rules.get(code);
      if (rule) expand(word, rule, flags, i + 1);
    }
    if (start >= checkpoint) {
      checkpoint = start + 4096;
      if (performance.now() >= deadline) {
        await yieldForInput();
        deadline = performance.now() + 4;
      }
    }
  }

  const compoundRules = compounds.map(pattern => new RegExp(Array.from(pattern, c => {
    const choices = parts.get(c)!;
    return choices.length ? "(?:" + choices.join("|") + ")" : c;
  }).join(""), "i"));
  return { ...settings, data, compoundRules, allowed };
}

export type EnglishDictionary = Awaited<ReturnType<typeof readDictionary>>;
