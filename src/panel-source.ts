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
export function panelImports(table: string) {
  let local = 0;
  let imports = "\nimport{";
  for (let i = 0; i < table.length; i += 2) {
    if (table[i] === "!") {
      local = alphabet.indexOf(table[i + 1]) * 64 + alphabet.indexOf(table[i + 2]);
      i += 3;
    }
    imports += table.slice(i, i + 2).trimEnd() + " as " + bindingName(local++) + ",";
  }
  return imports + "}from";
}

// Only the ASCII import table after the last NUL needs decoding.
export function panelSource(bytes: Uint8Array<ArrayBuffer>) {
  const start = bytes.lastIndexOf(0);
  const table = new TextDecoder().decode(bytes.subarray(start + 1));
  return { body: bytes.subarray(0, start), imports: panelImports(table) };
}
