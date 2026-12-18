import { artistNames, voicesOf } from "./song-parts";

export const LYSSNA_NS = "https://lyssna.org/ns/ttml";
export const validVoiceColor = (color: string) => /^#[0-9a-f]{6}$/i.test(color);

export function voiceKey(voice: string): string {
  const names = artistNames(voice).map(name => name.toLowerCase()).sort();
  return names.length ? names.join(" & ") : voice.trim().toLowerCase();
}

export type VoiceColors = Record<string, string>;
type ColoredSection = { singer?: string; voiceColors?: VoiceColors };

// Section headings travel with drafts and undo entries. Resolve by name so
// moving a voice to a different position never changes its color.
export function voicePalette(lines: readonly { voiceColors?: VoiceColors }[]) {
  const colors = new Map<string, string>();
  for (const line of lines) {
    if (!line.voiceColors) continue;
    for (const [name, color] of Object.entries(line.voiceColors)) {
      if (typeof color === "string" && validVoiceColor(color)) colors.set(voiceKey(name), color);
    }
  }
  return colors;
}

export function colorsForSection(names: readonly string[], palette: ReadonlyMap<string, string>) {
  if (!palette.size) return;
  const entries = names.flatMap(name => {
    const color = palette.get(voiceKey(name));
    return color ? [[name, color] as const] : [];
  });
  return entries.length ? Object.fromEntries(entries) : undefined;
}

export function applyVoicePalette<T extends ColoredSection>(lines: T[], palette: ReadonlyMap<string, string>): T[] {
  let next = lines;
  lines.forEach((line, index) => {
    if (!line.singer && !line.voiceColors) return;
    const voiceColors = colorsForSection(voicesOf(line.singer ?? ""), palette);
    if (JSON.stringify(voiceColors) === JSON.stringify(line.voiceColors)) return;
    if (next === lines) next = lines.slice();
    next[index] = { ...line, voiceColors };
  });
  return next;
}
