import { createElement, memo, type ReactElement } from "react";
import drawings from "./device-shapes.paths.json";
// Logo paths from Simple Icons 13.21.0 (CC0 1.0), 24x24 viewBox.
import logos from "./device.paths.json";

export type DeviceKind = keyof typeof drawings;
export type Platform = keyof typeof logos | "xbox" | "";

const deviceAliases = new Map<string, DeviceKind>([
  ["smartphone", "phone"], ["stb", "tv"], ["castvideo", "tv"], ["avr", "receiver"],
  ["gameconsole", "console"], ["automobile", "car"], ["carthing", "car"],
  ["smartwatch", "watch"], ["castaudio", "cast"], ["audiodongle", "cast"],
]);

export function deviceKind(type: string) {
  return Object.hasOwn(drawings, type) ? type as DeviceKind : deviceAliases.get(type);
}

type Shape = { tag: string; children?: Shape[] };
type Drawing = { shapes: Shape[]; logo?: { y: number; size: number } };
type Variants = { default: Drawing } & Record<string, Drawing>;

// Draw only the chosen variant. A shape holds its SVG attributes alongside
// the tag, with nested shapes for groups. Logos use the same 24-unit grid.
function drawShape({ tag, children, ...props }: Shape, key: number): ReactElement {
  return createElement(tag, { key, ...props }, children?.map(drawShape));
}

export const DeviceIcon = memo(function DeviceIcon({
  kind,
  platform = "",
  size = 22,
}: {
  kind: DeviceKind;
  platform?: string;
  size?: number;
}) {
  const variants: Variants = drawings[kind];
  const { shapes, logo } = Object.hasOwn(variants, platform) ? variants[platform] : variants.default;
  const path = Object.hasOwn(logos, platform) && logos[platform as keyof typeof logos];
  return (
    <svg
      className="device-icon"
      data-kind={kind}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {shapes.map(drawShape)}
      {logo && path && (
        <path
          d={path}
          fill="currentColor"
          stroke="none"
          transform={`translate(${12 - logo.size / 2} ${logo.y - logo.size / 2}) scale(${logo.size / 24})`}
        />
      )}
    </svg>
  );
});
