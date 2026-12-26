import { createElement, forwardRef } from "react";
import type { SVGProps } from "react";
import type shapes from "../vendor/lucide-react-1.76.0/icons.json";
import assets from "virtual:lyssna-assets";

type LucideIconNode = [string, SVGProps<SVGSVGElement>];
type LucideProps = SVGProps<SVGSVGElement> & {
  size?: number | string;
  absoluteStrokeWidth?: boolean;
  nonScalingStroke?: boolean;
};

export function packedIcon(name: keyof typeof shapes) {
  const [nodes, ...aliases] = assets[name] as [LucideIconNode[], ...string[]];
  return createIcon(name, nodes, aliases);
}

// The plugin uses a fixed 24-unit icon grid. Reuse the immutable SVG children
// across rows and renders, changing only the attributes on the outer SVG.
export function createIcon(name: string, nodes: LucideIconNode[], aliases: string[] = []) {
  const classes = ["lucide", ...[name, ...aliases].map(id => "lucide-" + id)].join(" ");
  const renderShapes = (fixed: boolean) => nodes.map(([tag, attrs], key) =>
    createElement(tag, { key, ...(fixed && { vectorEffect: "non-scaling-stroke" }), ...attrs }));
  let shapes: ReturnType<typeof renderShapes> | undefined;
  const Icon = forwardRef<SVGSVGElement, LucideProps>(({
    size = 24, width = size, height = size, color = "currentColor", strokeWidth = 2,
    absoluteStrokeWidth, nonScalingStroke, className, children, ...props
  }, ref) => {
    const accessible = children || Object.keys(props).some(key =>
      (key.startsWith("aria-") || key === "role" || key === "title") && props[key as keyof typeof props] != null);
    return createElement("svg", {
      ref, xmlns: "http://www.w3.org/2000/svg", width, height, viewBox: "0 0 24 24",
      fill: "none", stroke: color, strokeLinecap: "round", strokeLinejoin: "round",
      strokeWidth: absoluteStrokeWidth ? Number(strokeWidth) * 24 / Number(width) : strokeWidth,
      className: className ? classes + " " + className : classes,
      ...(!accessible && { "aria-hidden": "true" }),
      ...props,
    }, nonScalingStroke ? renderShapes(true) : (shapes ??= renderShapes(false)), children);
  });
  Icon.displayName = name;
  return Icon;
}
