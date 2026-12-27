import { useLayoutEffect, useMemo, useRef } from "react";
import { useRomanizedLyrics } from "../lyssna/romanization";
import { romanizeRequest } from "./ttml-readings";
import { romanParts, type CreatorLine } from "./ttml-creator-model";

export const creatorRomanizationKey = "lyssna.ttml-romanization-view";

export function useCreatorRomanization(lines: CreatorLine[], enabled: boolean, romajiAsWritten: boolean) {
  // Compare against the last committed draft. Timing edits keep both the
  // in-flight request and the display, while manual readings only affect display.
  const previous = useRef<{
    lines: CreatorLine[];
    request: ReturnType<typeof romanizeRequest>;
    romanized: ReturnType<typeof useRomanizedLyrics>;
    readings: string[][];
  }>(undefined);
  const request = useMemo(() => {
    if (!enabled) return;
    const last = previous.current;
    if (last && sameCreatorText(last.lines, lines, "request")) return last.request;
    return romanizeRequest(lines.map(({ romanization, units }) => ({
      background: false, opposite: false, romanization, units,
    })), true);
  }, [enabled, lines]);
  const romanized = useRomanizedLyrics(request, enabled, false, romajiAsWritten);

  const readings = useMemo(() => {
    if (!enabled) return;
    const last = previous.current;
    if (last && last.romanized === romanized && sameCreatorText(last.lines, lines)) return last.readings;
    return lines.map((line, index) => {
      const generated = romanized?.lines[index]?.words;
      return line.units.map((unit, at) => {
        const reading = unit.roman ? romanParts(unit).join("") : generated?.length === line.units.length ? generated[at].text.trim() : "";
        return reading !== unit.text ? reading : "";
      });
    });
  }, [enabled, lines, romanized]);
  useLayoutEffect(() => {
    previous.current = request && readings ? { lines, request, romanized, readings } : undefined;
  }, [lines, request, romanized, readings]);
  return readings;
}

export function sameCreatorText(before: CreatorLine[], after: CreatorLine[], mode: "draft" | "request" = "draft") {
  if (before.length !== after.length) return false;
  for (let i = 0; i < before.length; i++) {
    const line = before[i], next = after[i];
    if (line === next) continue;
    if (line.romanization !== next.romanization || line.units.length !== next.units.length) return false;
    if (mode === "draft" && (line.translation !== next.translation || line.part !== next.part ||
        line.singer !== next.singer || line.spaceAfter !== next.spaceAfter)) return false;
    for (let at = 0; at < line.units.length; at++) {
      const unit = line.units[at], other = next.units[at];
      if (unit === other) continue;
      if (unit.text !== other.text || unit.joined !== other.joined) return false;
      if (mode === "draft" && (unit.explicitSpace !== other.explicitSpace || unit.roman !== other.roman ||
          unit.romanSpaced !== other.romanSpaced)) return false;
    }
  }
  return true;
}
