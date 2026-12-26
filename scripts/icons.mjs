// Resolve aliases from the pinned Lucide entrypoint. Pure calls let the
// bundler discard unused icons before we import any of their SVG data.
export function compactIcons() {
  return {
    name: "lyssna-icons",
    apply: "build",
    transform: {
      filter: { id: /\/lucide-react\/dist\/esm\/lucide-react\.mjs$/ },
      handler(code) {
        const lines = ['import { packedIcon } from "/src/icon.ts";'];
        for (const statement of this.parse(code).body) {
          if (statement.type !== "ExportNamedDeclaration") continue;
          const file = statement.source?.value.match(/^\.\/icons\/([a-z0-9-]+)\.mjs$/)?.[1];
          if (!file) continue;
          const names = statement.specifiers.map(spec => spec.exported.name);
          const local = "icon" + lines.length;
          lines.push(`const ${local} = /* @__PURE__ */ packedIcon("__LYSSNA_ICON__${file}");`,
            `export { ${names.map(name => local + " as " + name).join(", ")} };`);
        }
        return { code: lines.join("\n"), map: null };
      },
    },
  };
}

// Load only paths that survived tree shaking, including aliased icons.
export async function packIcons(code, assets) {
  const files = new Set(Array.from(code.matchAll(/__LYSSNA_ICON__([a-z0-9-]+)/g), match => match[1]));
  await Promise.all([...files].map(async file => {
    const { __iconData: icon } = await import("lucide-react/icons/" + file);
    if (icon?.name !== file || icon.size !== 24 || !icon.node.every(node => node.length === 2))
      throw new Error("Unsupported Lucide icon data for " + file);
    // Keys only identify siblings inside one immutable icon. Render with
    // stable local indices instead of shipping hundreds of generated IDs.
    const nodes = icon.node.map(([tag, { key, ...attributes }]) => [tag, attributes]);
    assets.set(file, [nodes, ...(icon.aliases ?? [])]);
  }));
  return code.replaceAll("__LYSSNA_ICON__", "");
}
