import { gzipSync } from "node:zlib";

// The plugin ships as one ES module. Pack its large inline styles together
// so the browser needs only one decompression stream during module import.
export function compressStyles() {
  const styles = new Map();
  let sourceRoot;
  const moduleId = "virtual:lyssna-styles";
  const placeholder = "__LYSSNA_COMPRESSED_STYLES__";
  return {
    name: "lyssna-inline-styles",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      sourceRoot = config.root + "/src/";
    },
    resolveId(id) {
      if (id === moduleId) return "\0" + id;
    },
    load(id) {
      if (id !== "\0" + moduleId) return;
      return `import { inflate } from "/src/inline-assets.ts";
        export default await inflate("${placeholder}").json();`;
    },
    transform(code, id) {
      // Vite already minified the CSS and resolved its URLs. Leave small
      // sheets, embedded WOFF2 fonts and unresolved assets alone.
      if (!id.startsWith(sourceRoot) || !id.endsWith(".css?inline") || code.length < 4096 ||
          code.includes("data:font/") || code.includes("__VITE_ASSET__")) return;
      const match = /^export default (".*");?$/s.exec(code.trim());
      if (!match) return;
      const key = id.slice(sourceRoot.length);
      styles.set(key, JSON.parse(match[1]));
      return {
        code: `import styles from "${moduleId}";
          export default styles[${JSON.stringify(key)}];`,
        map: null,
      };
    },
    renderChunk(code) {
      if (!code.includes(placeholder)) return;
      // Transform order depends on worker scheduling. Keep builds reproducible.
      const sorted = Object.fromEntries([...styles.keys()].sort().map(key => [key, styles.get(key)]));
      const packed = gzipSync(JSON.stringify(sorted), { level: 9 }).toString("base64");
      return { code: code.replace(placeholder, packed), map: null };
    },
  };
}
