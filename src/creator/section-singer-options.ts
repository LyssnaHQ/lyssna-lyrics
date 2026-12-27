import { rgbHex } from "../color";
import { resolveSongVoices } from "../lyssna/voice-colors";
import { artistNames, voicesOf } from "./song-parts";
import type { CreatorLine } from "./ttml-creator-model";
import { voiceKey } from "./voice-palette";

// Gather candidates once per song edit. Typing in a singer box only needs
// to remove the current selections from this ordered list.
export function singerChoices(lines: CreatorLine[], artists: readonly { name: string }[]) {
  const sources = new Set<string>();
  for (const line of lines) {
    if (line.singer) for (const voice of voicesOf(line.singer)) sources.add(voice);
    if (line.sungBy) sources.add(line.sungBy);
    for (const unit of line.units) if (unit.sungBy) sources.add(unit.sungBy);
  }
  for (const artist of artists) if (artist.name) sources.add(artist.name);

  const seen = new Set<string>();
  const choices: string[] = [];
  for (const name of sources) {
    for (const value of [name, ...artistNames(name)]) {
      const key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      choices.push(value);
    }
  }
  return choices;
}

export function automaticSingerColors(lines: CreatorLine[], sectionIndex: number, names: string) {
  const sections = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (index === sectionIndex) sections.push({ section: line.part || "New", section_singer: names });
    else if (line.part) sections.push({ section: line.part, section_singer: line.singer });
  }
  const palette = new Map<string, string>();
  for (const line of resolveSongVoices(sections)) {
    for (const { name, rgb } of line.headingVoices ?? []) {
      const [r, g, b] = rgb.split(" ").map(Number);
      palette.set(voiceKey(name), rgbHex(r, g, b));
    }
  }
  return palette;
}
