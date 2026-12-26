import { Visitor } from "vite";

// Frequently repeated HTML and SVG tags in the main plugin. Bind only the
// first argument so React still receives the original props and children.
const tags = new Set([
  "div", "button", "span", "p", "option", "strong", "small", "path", "input",
  "section", "img", "a", "label", "li", "h4", "ul", "rect", "i", "header",
  "h2", "h3", "circle", "svg", "g", "canvas", "form", "footer", "em", "kbd",
  "dialog", "code", "aside", "time", "b", "article", "details", "summary", "ol",
]);
const prefix = "lyssnaTag_";
const moduleId = "virtual:lyssna-tags";

export function shareElements() {
  return {
    name: "lyssna-share-elements",
    apply: "build",
    enforce: "post",
    resolveId(id) {
      if (id === moduleId) return "\0" + id;
    },
    load(id) {
      if (id !== "\0" + moduleId) return;
      return [
        'import { createElement } from "react";',
        ...Array.from(tags, tag =>
          `export const ${prefix}${tag} = /* @__PURE__ */ createElement.bind(undefined, "${tag}");`),
      ].join("\n");
    },
    transform(code, id) {
      if (!id.endsWith(".tsx") || !code.includes("hostElement(") || code.includes(prefix)) return;
      const bindings = new Set();
      const parts = [];
      let start = 0;
      // Visit calls in source order, including nested JSX. Only consume the
      // generated prefix. This leaves spreads, keys and children untouched.
      new Visitor({
        CallExpression(node) {
          if (node.callee.name !== "hostElement" || !code.startsWith("hostElement(", node.start)) return;
          const [tag] = node.arguments;
          if (tag?.type !== "Literal" || !tags.has(tag.value) || code[tag.end] !== ",") return;
          const name = prefix + tag.value;
          bindings.add(name);
          parts.push(code.slice(start, node.start), name, "(");
          start = tag.end + 1;
        },
      }).visit(this.parse(code));
      if (bindings.size === 0) return;
      parts.push(code.slice(start));
      return `import { ${[...bindings].join(", ")} } from "${moduleId}";\n` + parts.join("");
    },
  };
}
