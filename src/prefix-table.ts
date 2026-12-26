// Each group contains alternating suffixes and values, with priority
// preserved by insertion order. Expand only the prefixes the user needs.
export function prefixTable(source: Record<string, string>) {
  const empty = new Map<string, string>();
  const groups = new Map<string, Map<string, string>>();
  return (key: string): ReadonlyMap<string, string> => {
    const prefix = key.slice(0, 2);
    const packed = source[prefix];
    if (!packed) return empty;
    let group = groups.get(prefix);
    if (!group) {
      const words = packed.split(" ");
      group = new Map();
      for (let i = 0; i < words.length; i += 2) group.set(prefix + words[i], words[i + 1]);
      groups.set(prefix, group);
    }
    return group;
  };
}
