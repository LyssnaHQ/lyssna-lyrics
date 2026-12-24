import { useMemo } from "react";
import { useRomanizedLyrics } from "../lyssna/romanization";
import { romanizeRequest } from "./ttml-readings";
import { romanParts, type CreatorLine } from "./ttml-creator-model";

export const creatorRomanizationKey = "lyssna.ttml-romanization-view";

export function useCreatorRomanization(lines: CreatorLine[], enabled: boolean, romajiAsWritten: boolean) {
  // Only the text and its word boundaries matter to the romanizer. Timing edits reuse the request.
  const source = useMemo(() => enabled ? JSON.stringify(lines.map(({ romanization, units }) => ({
    background: false, opposite: false, romanization, units: units.map(({ text, joined }) => ({ text, joined })),
  }))) : undefined, [enabled, lines]);
  const request = useMemo(() => source ? romanizeRequest(JSON.parse(source) as CreatorLine[], true) : undefined, [source]);
  const romanized = useRomanizedLyrics(request, enabled, false, romajiAsWritten);

  return useMemo(() => enabled ? lines.map((line, index) => {
    const generated = romanized?.lines[index]?.words;
    return line.units.map((unit, at) => {
      const reading = unit.roman ? romanParts(unit).join("") : generated?.length === line.units.length ? generated[at].text.trim() : "";
      return reading !== unit.text ? reading : "";
    });
  }) : undefined, [enabled, lines, romanized]);
}

export function sameCreatorText(before: CreatorLine[], after: CreatorLine[]) {
  return before.length === after.length && before.every((line, index) => {
    const next = after[index];
    return line === next || (line.translation === next.translation && line.romanization === next.romanization &&
      line.part === next.part && line.singer === next.singer && line.spaceAfter === next.spaceAfter &&
      line.units.length === next.units.length && line.units.every((unit, at) => {
        const other = next.units[at];
        return unit === other || (unit.text === other.text && unit.joined === other.joined &&
          unit.explicitSpace === other.explicitSpace && unit.roman === other.roman && unit.romanSpaced === other.romanSpaced);
      }));
  });
}
