import affix from "nspell/lib/util/affix.js";
import parse from "nspell/lib/util/dictionary.js";
import complete from "nspell/lib/dictionary.js";
import correct from "nspell/lib/correct.js";
import suggest from "nspell/lib/suggest.js";

function yieldForInput() {
  const scheduler = (globalThis as { scheduler?: { yield?(): Promise<void> } }).scheduler;
  return scheduler?.yield?.() ?? new Promise<void>(resolve => setTimeout(resolve, 0));
}

// nspell 2.1.5 expands English inflections into a large lookup table. Parse
// complete lines in small batches so typing and playback can continue.
export async function buildSpelling(rules: string, words: string) {
  const state = { ...affix(rules), data: Object.create(null), correct, suggest };
  let start = words.indexOf("\n") + 1;
  let deadline = performance.now() + 4;
  while (start < words.length) {
    const newline = words.indexOf("\n", start + 4096);
    const end = newline < 0 ? words.length : newline;
    // The parser skips the dictionary's initial count line in every batch.
    parse("\n" + words.slice(start, end), state, state.data);
    start = end + 1;
    if (start < words.length && performance.now() >= deadline) {
      await yieldForInput();
      deadline = performance.now() + 4;
    }
  }
  // Compile compound rules once, after every word and affix is available.
  complete.call(state, "0\n");
  return state;
}
