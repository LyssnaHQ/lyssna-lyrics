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
// Only share common, ordered sets of literal props. Each helper creates
// a fresh object, preserving property order and the original values.
const props = new Map([
  "className", "size", "size,aria-hidden", "className,role", "className,aria-hidden",
  "className,aria-label", "className,role,aria-label", "key,label,help,keywords",
  "x,y,width,height,rx", "value", "aria-hidden",
].map((fields, i) => [fields, prefix + "props" + i]));

function propsFactory([fields, name]) {
  const keys = fields.split(",");
  const args = [];
  const entries = keys.map(key => {
    if (key === "aria-hidden") return '"aria-hidden": "true"';
    const arg = "v" + args.length;
    args.push(arg);
    return JSON.stringify(key) + ": " + arg;
  });
  return `export function ${name}(${args.join(", ")}) { return { ${entries.join(", ")} }; }`;
}

const moduleId = "virtual:lyssna-tags";

export function shareElements() {
  return {
    name: "lyssna-share-elements",
    // The small seasonal bundle grows after compression with these helpers.
    apply(config, { command }) {
      return command === "build" && config.build?.lib?.entry === "src/plugin.tsx";
    },
    enforce: "post",
    resolveId(id) {
      if (id === moduleId) return "\0" + id;
    },
    load(id) {
      if (id !== "\0" + moduleId) return;
      return [
        'import { createElement } from "react";',
        ...Array.from(props, propsFactory),
        ...Array.from(tags, tag =>
          `export const ${prefix}${tag} = /* @__PURE__ */ createElement.bind(undefined, "${tag}");`),
      ].join("\n");
    },
    transform(code, id) {
      if (!id.endsWith(".tsx") || !code.includes("hostElement(") || code.includes(prefix)) return;
      const bindings = new Set();
      const parts = [];
      let start = 0;
      // Visit calls in source order. Never consume a nested JSX expression.
      new Visitor({
        CallExpression(node) {
          if (node.callee.name !== "hostElement" || !code.startsWith("hostElement(", node.start)) return;
          const [tag, attributes] = node.arguments;
          if (tag?.type === "Literal" && tags.has(tag.value) && code[tag.end] === ",") {
            const name = prefix + tag.value;
            bindings.add(name);
            parts.push(code.slice(start, node.start), name, "(");
            start = tag.end + 1;
          } else if (tag?.type !== "Identifier") return;

          if (attributes?.type !== "ObjectExpression") return;
          const keys = [], values = [];
          for (const field of attributes.properties) {
            if (field.type !== "Property" || field.computed || field.value.type !== "Literal") return;
            const key = field.key.name ?? field.key.value;
            if (typeof key !== "string" || key.includes(",")) return;
            keys.push(key);
            if (key === "aria-hidden") {
              if (field.value.value !== "true") return;
            } else values.push(code.slice(field.value.start, field.value.end));
          }
          const helper = props.get(keys.join(","));
          if (!helper) return;
          bindings.add(helper);
          parts.push(code.slice(start, attributes.start), "/* @__PURE__ */ ", helper, "(", values.join(", "), ")");
          start = attributes.end;
        },
      }).visit(this.parse(code));
      if (bindings.size === 0) return;
      parts.push(code.slice(start));
      return `import { ${[...bindings].join(", ")} } from "${moduleId}";\n` + parts.join("");
    },
  };
}
