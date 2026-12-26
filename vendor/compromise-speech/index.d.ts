/** Interior UTF-16 offsets from compromise-speech 0.2.0, src/syllables/split/find-cuts.
 * Keep the shared exception dictionary and rule tables together on upgrades.
 * Returned arrays can belong to the dictionary. Never mutate them. */
export default function findCuts(lowercaseWord: string): readonly number[];
