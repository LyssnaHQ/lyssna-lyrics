import { ttmlParagraphs } from "./ttml-export";
import { type CreatorLine } from "./ttml-creator-model";
import { version } from "../../package.json";

type Feature = "genius_lyrics" | "genius_sections" | "genius_voices" | "genius_background" |
  "genius_translation" | "auto_format" | "auto_split" | "auto_romanize";
type Page = { id?: number; url?: string };
export type DraftAssist = { genius?: Page; features: Feature[]; formatted?: boolean };

export function recordAssist(previous: DraftAssist | undefined, features: Feature[], page?: Page): DraftAssist {
  const genius = page?.id || page?.url ? { id: page.id, url: page.url } : previous?.genius;
  return { genius, features: [...new Set([...(previous?.features ?? []), ...features])],
    formatted: previous?.formatted || features.includes("auto_format") || undefined };
}

export function assistHints(draft: DraftAssist | undefined, lines: CreatorLine[], xml: string) {
  if (!draft) return;
  const auto_reading_lines: number[] = [];
  if (draft.features.includes("auto_romanize")) {
    const { paragraphs } = ttmlParagraphs(lines);
    const exported = new DOMParser().parseFromString(xml, "application/xml").getElementsByTagNameNS("*", "p");
    // Review edits can preserve the source XML. Avoid guessing if grouping changed.
    if (paragraphs.length === exported.length) paragraphs.forEach(({ lead }, index) => {
      const readings = lead?.units.filter(unit => unit.roman);
      if (readings?.length && readings.every(unit => unit.romanAuto) && !lead?.units.some(unit => unit.romanAuto === false)) auto_reading_lines.push(index);
    });
  }
  return { ...draft, version: 1, auto_reading_lines, tool: { name: "lyssna-lyrics-ext", version } };
}
export type AssistHints = ReturnType<typeof assistHints>;
