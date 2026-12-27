import { Visitor } from "vite";

// Frequently repeated HTML and SVG tags in the main plugin. Bind only the
// first argument so React still receives the original props and children.
const tags = new Set([
  "div", "button", "span", "p", "strong", "small", "path", "input",
  "section", "img", "a", "label", "li", "h4", "ul", "rect", "i", "header",
  "h2", "h3", "circle", "svg", "g", "canvas", "form", "footer", "em", "kbd",
  "dialog", "code", "aside", "time", "b", "article", "details", "summary", "ol",
]);
// These elements also occur often enough without props to bind the null
// argument once. Keep the original children, including zero or many.
const bareTags = new Set(["span", "strong", "small", "p", "h4", "div", "h3", "section", "h2", "i"]);
const prefix = "lyssnaTag_";
// Share common, ordered sets of JSX props. Each helper creates
// a fresh object, preserving property order and the original values.
const props = new Map([
  "className", "className,role", "className,aria-hidden",
  "className,aria-label", "className,role,aria-label", "key,label,help,keywords",
  "x,y,width,height,rx", "value", "aria-hidden",
  "type,className,disabled,onClick", "type,disabled,onClick", "type,className,onClick",
  "type,className,aria-label,onClick", "type,onClick", "type,className,aria-label,title,onClick",
  "className,aria-label,value,onChange,options", "className,aria-label,value,disabled,onChange,options",
  "aria-label,value,onChange,options", "aria-label,value,disabled,onChange,options", "label,checked,onChange",
  "href,target,rel", "className,href,target,rel",
  "className,style", "className,ref", "key,className", "src,alt,draggable", "className,title", "key,value", "key", "role",
].map((fields, i) => [fields, prefix + "props" + i]));

const fixedProps = new Map([
  ["aria-hidden", "true"], ["type", "button"],
  ["target", "_blank"], ["rel", "noopener noreferrer"],
]);

function propsFactory([fields, name]) {
  const keys = fields.split(",");
  const args = [];
  const entries = keys.map(key => {
    if (fixedProps.has(key)) return JSON.stringify(key) + ": " + JSON.stringify(fixedProps.get(key));
    const arg = "v" + args.length;
    args.push(arg);
    return JSON.stringify(key) + ": " + arg;
  });
  return `export const ${name} = (${args.join(", ")}) => ({ ${entries.join(", ")} });`;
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
        'import { createElement, Fragment, useRef } from "react";',
        `export const ${prefix}nullRef = useRef.bind(undefined, null);`,
        `export const ${prefix}emptyRef = useRef.bind(undefined, undefined);`,
        "const bindBare = type => createElement.bind(undefined, type, null);",
        `export const ${prefix}fragment = /* @__PURE__ */ bindBare(Fragment);`,
        ...Array.from(bareTags, tag =>
          `export const ${prefix}bare_${tag} = /* @__PURE__ */ bindBare("${tag}");`),
        ...Array.from(props, propsFactory),
        `export const ${prefix}sized = (type, size) => createElement(type, { size });`,
        `export const ${prefix}decorative = (type, size) => createElement(type, { size, "aria-hidden": "true" });`,
        "const bindTag = type => createElement.bind(undefined, type);",
        ...Array.from(tags, tag =>
          `export const ${prefix}${tag} = /* @__PURE__ */ bindTag("${tag}");`),
      ].join("\n");
    },
    transform(code, id) {
      if (!id.endsWith(".tsx") || !code.includes("hostElement(") || code.includes(prefix)) return;
      const bindings = new Set();
      const parts = [];
      let start = 0;
      // Visit calls in source order. Never consume a nested JSX expression.
      const ast = this.parse(code);
      const importsRef = ast.body.some(node => node.type === "ImportDeclaration" && node.source.value === "react" &&
        node.specifiers.some(item => item.imported?.name === "useRef" && item.local.name === "useRef"));
      new Visitor({
        CallExpression(node) {
          // A props helper may already have copied this whole expression.
          if (node.start < start) return;
          // Bind the initial value only. React still creates a distinct ref at
          // each call site and keeps the same hook order on later renders.
          if (importsRef && node.callee.name === "useRef") {
            const call = code.slice(node.start, node.end);
            if (call !== "useRef(null)" && call !== "useRef(undefined)") return;
            const name = prefix + (call === "useRef(null)" ? "nullRef" : "emptyRef");
            bindings.add(name);
            parts.push(code.slice(start, node.start), name, "()");
            start = node.end;
            return;
          }
          if (node.callee.name !== "hostElement" || !code.startsWith("hostElement(", node.start)) return;
          const [tag, attributes] = node.arguments;
          if (attributes?.type === "Literal" && attributes.value === null &&
              code.startsWith("null", attributes.start) && [",", ")"].includes(code[attributes.end]) &&
              (tag.name === "hostFragment" || bareTags.has(tag.value))) {
            const name = prefix + (tag.name === "hostFragment" ? "fragment" : "bare_" + tag.value);
            bindings.add(name);
            parts.push(code.slice(start, node.start), name, "(");
            start = attributes.end + (code[attributes.end] === "," ? 1 : 0);
            return;
          }
          if (tag?.type === "Literal" && tags.has(tag.value) && code[tag.end] === ",") {
            const name = prefix + tag.value;
            bindings.add(name);
            parts.push(code.slice(start, node.start), name, "(");
            start = tag.end + 1;
          } else if (tag?.type !== "Identifier") return;

          if (attributes?.type !== "ObjectExpression") return;
          const keys = [], values = [];
          for (const field of attributes.properties) {
            if (field.type !== "Property" || field.computed || field.method || field.kind !== "init") return;
            const key = field.key.name ?? field.key.value;
            if (typeof key !== "string" || key.includes(",")) return;
            keys.push(key);
            if (fixedProps.has(key)) {
              if (field.value.type !== "Literal" || field.value.value !== fixedProps.get(key)) return;
            } else {
              // Moving anonymous callbacks into arguments can drop inferred
              // function names. Limit that to handlers that ignore their names.
              const kind = field.value.type;
              if (kind === "FunctionExpression" || kind === "ClassExpression") return;
              if (kind === "ArrowFunctionExpression" && key !== "onClick" && key !== "onChange" && key !== "ref") return;
              // Comma expressions depend on their parentheses. Leave nested
              // JSX to the visitor so substitutions never overlap.
              if (kind === "SequenceExpression") return;
              const value = code.slice(field.value.start, field.value.end);
              if (value.includes("hostElement(")) return;
              values.push(value);
            }
          }
          const fields = keys.join(",");
          // Size-only component calls need no children. Create fresh props
          // and an element in one call, keeping the component expression first.
          if (tag.type === "Identifier" && node.arguments.length === 2 &&
              (fields === "size" || fields === "size,aria-hidden")) {
            const name = prefix + (fields === "size" ? "sized" : "decorative");
            bindings.add(name);
            parts.push(code.slice(start, node.start), name, "(", code.slice(tag.start, tag.end), ", ", values[0], ")");
            start = node.end;
            return;
          }
          const helper = props.get(fields);
          if (!helper) return;
          bindings.add(helper);
          parts.push(code.slice(start, attributes.start), "/* @__PURE__ */ ", helper, "(", values.join(", "), ")");
          start = attributes.end;
        },
      }).visit(ast);
      if (bindings.size === 0) return;
      parts.push(code.slice(start));
      return `import { ${[...bindings].join(", ")} } from "${moduleId}";\n` + parts.join("");
    },
  };
}
