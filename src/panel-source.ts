// The bundler gives shared bindings short ASCII names. Encode the first
// character with 54 choices and the optional second with 64 (digits too).
export const alphabet = "$ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz0123456789";

export function bindingName(code: number) {
  return alphabet[code % 54] + (alphabet[Math.floor(code / 54) - 1] ?? "");
}

export function panelFilename(sha256: string) {
  return "lyric-panel-" + sha256.slice(0, 16) + ".bin";
}

// The final two bytes give the length of the import table. Keep the panel
// code as a byte view so only its small import declaration needs decoding.
export function panelSource(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const end = bytes.length - 2;
  const start = end - view.getUint16(end, true);
  let local = -1;
  let imports = "\nimport{";
  for (let i = start; i < end; i += 2) {
    const entry = view.getUint16(i, true);
    const name = entry & 0xfff;
    if (entry >= 0xf000) {
      local = name - 1;
      continue;
    }
    local += 1 + (entry >> 12);
    imports += bindingName(name) + " as " + bindingName(local) + ",";
  }
  return { body: bytes.subarray(0, start), imports: imports + "}from" };
}
