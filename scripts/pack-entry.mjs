import { entryLimit } from "../src/expand-words.ts";
import { bundleScript } from "./inline-assets.mjs";
import { splitEntry } from "./split-entry.mjs";
import { packAsset } from "./pack-asset.mjs";
import { packWords } from "./pack-words.mjs";

// Keep the getter valid even if the source fast path is unavailable.
// Only emit unescaped literals for the two ASCII payloads.
function literal(value) {
  if (/[\\'\r\n]/.test(value)) throw new Error("Unexpected escape in entry data");
  return "()=>'" + value + "'";
}

export async function packEntry(context, { data, source }, bindings) {
  const names = data.map(([name]) => name);
  const header = "const " + data.map(([name, value]) => name + "=" + JSON.stringify(value)).join(",") + ";";
  const [loader, parts] = await Promise.all([
    bundleScript("src/packed-entry.ts"),
    splitEntry(context, source, names, header, bindings),
  ]);
  const scripts = parts.map(part => Buffer.from(part.script));
  const stream = await packAsset(packWords([Buffer.concat(scripts)], { script: true, limit: entryLimit }));
  let end = 0;
  const fields = {
    __LYSSNA_SCRIPT__: literal(stream),
    __LYSSNA_ASSETS__: literal(header),
    __LYSSNA_PARTS__: JSON.stringify(parts.map(({ imports }, i) => [end += scripts[i].length, ...imports])),
    __LYSSNA_START__: JSON.stringify(bindings.start),
  };

  const code = loader.replace(/__LYSSNA_\w+__/g, key => {
    if (!Object.hasOwn(fields, key)) throw new Error("Unexpected entry field " + key);
    const value = fields[key];
    delete fields[key];
    return value;
  });
  if (Object.keys(fields).length) throw new Error("Missing entry fields " + Object.keys(fields));
  context.parse(code);
  return code;
}
