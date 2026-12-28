export type PackedPrefixes = Record<string, [secondCharacters: string, ...rows: string[]]>;

// See packPrefixes in scripts/compress-text.mjs. Decode on first use and
// preserve insertion order for autocomplete.
export function prefixTable(source: PackedPrefixes, spellings = false) {
  const empty = new Map<string, string>();
  const groups: Record<string, Record<string, Map<string, string>>> = Object.create(null);
  return (key: string): ReadonlyMap<string, string> => {
    const first = key[0], second = key[1] ?? "";
    const cached = groups[first]?.[second];
    if (cached) return cached;
    const row = source[first];
    const at = row?.[0].indexOf(second || " ") ?? -1;
    if (at < 0 || second === " ") return empty;
    const packed = row[at + 1];
    const prefix = key.slice(0, 2);
    const words = packed.split(" ");
    const group = new Map<string, string>();
    if (spellings) {
      const count = words.length / 2;
      for (let i = 0; i < count; i++) {
        const word = prefix + words[i];
        const value = words[count + i];
        const same = value.charCodeAt(0) - 48;
        group.set(word, same >= 0 && same <= 9 ? word.slice(0, same) + value.slice(1) : value);
      }
    } else {
      const offset = 0x1f1e6 - 97;
      for (let i = 0; i < words.length; i += 2) {
        const name = prefix + words[i];
        group.set(name, words[i + 1] || String.fromCodePoint(
          offset + name.charCodeAt(name.length - 2), offset + name.charCodeAt(name.length - 1)));
      }
    }
    (groups[first] ??= Object.create(null))[second] = group;
    return group;
  };
}
