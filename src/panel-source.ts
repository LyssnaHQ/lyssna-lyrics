// The bundler gives shared bindings short ASCII names. Encode the first
// character with 54 choices and the optional second with 64 (digits too).
export const alphabet = "$ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz0123456789";

export function bindingName(code: number) {
  return alphabet[code % 54] + (alphabet[Math.floor(code / 54) - 1] ?? "");
}

export function panelFilename(sha256: string) {
  return "lyric-panel-" + sha256.slice(0, 16) + ".bin";
}

// Local names normally follow one another. "!" resets the index with
// two base-64 digits. Every export name takes exactly two ASCII bytes.
export function panelImports(
  table: string, masks = "", width = 0, selected = 0, resolve: (name: string) => string = () => "entry",
) {
  let local = 0, bit = 0;
  const groups = new Map<string, string>();
  for (let i = 0; i < table.length; i += 2) {
    if (table[i] === "!") {
      local = alphabet.indexOf(table[i + 1]) * 64 + alphabet.indexOf(table[i + 2]);
      i += 3;
    }
    // One bit per destination. Combining modules selects multiple bits.
    if (!selected || ((masks.charCodeAt(bit >> 3) >> (bit & 7)) & selected)) {
      const name = table.slice(i, i + 2).trimEnd();
      const url = resolve(name);
      groups.set(url, (groups.get(url) ?? "") + name + " as " + bindingName(local) + ",");
    }
    bit += width;
    local++;
  }
  let imports = "\n";
  for (const [url, names] of groups) imports += "import{" + names + "}from" + JSON.stringify(url) + ";";
  return imports;
}

// Each group stores a common suffix and the first letters that use it.
function bindingList(packed: string, selected = 15) {
  let names = "";
  for (const group of packed.split(",")) {
    if (!group || !(parseInt(group[0], 16) & selected)) continue;
    const [suffix, letters] = group.slice(1).split("=");
    for (const letter of letters) names += letter + suffix + ",";
  }
  return names;
}

type PanelSource = { body: Uint8Array<ArrayBuffer>; table: string };

// The main table maps aliases to startup modules. Each "#" adds a byte
// boundary and the names to share with later pieces. Combining pieces
// combines their destination masks and preserves statement order.
export function linkPanel(
  { body, table }: PanelSource, urls: string[],
  create: (source: Uint8Array<ArrayBuffer>, links: string) => string,
  resolve: (name: string) => string, cores = globalThis.navigator?.hardwareConcurrency,
) {
  const [main, ...cuts] = table.split("#");
  const [bindings, encoded] = main.split(":");
  const masks = atob(encoded);
  const count = cuts.length + 1;
  const width = count > 2 ? 4 : 2;
  const stride = cores === 1 ? count : cores === 2 ? Math.ceil(count / 2) : 1;
  const exports: string[] = [];
  let start = 0;
  for (let i = 0; i < count; i += stride) {
    const limit = Math.min(i + stride, count);
    const selected = (1 << limit) - (1 << i);
    let links = panelImports(bindings, masks, width, selected, resolve);
    for (const [j, url] of urls.entries())
      links += "import{" + bindingList(exports[j], selected) + "}from" + JSON.stringify(url) + ";";
    let stop = body.length;
    if (limit < count) {
      const shared = cuts.slice(i, limit).map(cut => cut.split(":"));
      stop = Number(shared.at(-1)![0]);
      const names = shared.map(pair => pair[1]).join(",");
      links += "export{" + bindingList(names) + "};";
      exports.push(names);
    }
    urls.push(create(body.subarray(start, stop), links));
    start = stop;
  }
}

// Only the ASCII import table after the last NUL needs decoding.
export function panelSource(bytes: Uint8Array<ArrayBuffer>) {
  const start = bytes.lastIndexOf(0);
  const table = new TextDecoder().decode(bytes.subarray(start + 1));
  return { body: bytes.subarray(0, start), table };
}
