import { isHexColor } from "../color";
import { isString } from "../value-types";
import { artistNames } from "./song-parts";

export const LYSSNA_NS = "https://lyssna.org/ns/ttml";
export { isHexColor as validVoiceColor };

// A heading can recur throughout a song and across edits. Keep only a
// small working set. Copy names before handing them to the UI.
type ParsedVoice = { readonly key: string; readonly names: readonly string[] };
const parsedVoices = new Map<string, ParsedVoice>();

export function parseVoice(voice: string): ParsedVoice {
  const cached = parsedVoices.get(voice);
  if (cached) return cached;
  const names = artistNames(voice);
  const key = names.length < 2
    ? (names[0] ?? voice.trim()).toLowerCase()
    : names.map(name => name.toLowerCase()).sort().join(" & ");
  const parsed = { key, names };
  if (voice.length <= 200) {
    if (parsedVoices.size >= 64) parsedVoices.clear();
    parsedVoices.set(voice, parsed);
  }
  return parsed;
}

export function voiceKey(voice: string): string {
  return parseVoice(voice).key;
}

export type VoiceColors = Record<string, string>;
export function sameVoiceColors(a?: VoiceColors, b?: VoiceColors) {
  return a === b || !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
}

// Section headings travel with drafts and undo entries. Resolve by name so
// moving a voice to a different position never changes its color.
export function voicePalette(lines: readonly { voiceColors?: VoiceColors }[]) {
  const colors = new Map<string, string>();
  for (const line of lines) {
    if (!line.voiceColors) continue;
    for (const name of Object.keys(line.voiceColors)) {
      const color = line.voiceColors[name];
      if (isString(color) && isHexColor(color)) colors.set(voiceKey(name), color);
    }
  }
  return colors;
}

export function colorsForSection(names: readonly string[], palette: ReadonlyMap<string, string>) {
  if (!palette.size) return;
  const entries: [string, string][] = [];
  for (const name of names) {
    const color = palette.get(voiceKey(name));
    if (color) entries.push([name, color]);
  }
  return entries.length ? Object.fromEntries(entries) : undefined;
}
