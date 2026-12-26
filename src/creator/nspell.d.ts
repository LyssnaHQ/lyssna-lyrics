// Private entry points of the pinned nspell release. Keep the parser and
// rule compiler together when updating the dependency.
declare module "nspell/lib/util/affix.js" {
  export default function affix(rules: string): object;
}
declare module "nspell/lib/util/dictionary.js" {
  export default function parse(words: string, options: object, data: object): void;
}
declare module "nspell/lib/dictionary.js" {
  export default function complete(this: object, words: string): void;
}
declare module "nspell/lib/correct.js" {
  export default function correct(this: object, word: string): boolean;
}
declare module "nspell/lib/suggest.js" {
  export default function suggest(this: object, word: string): string[];
}
