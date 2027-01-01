import { hasLyssnaSession, lyssnaAccountRequest } from "../lyssna-account";
import { sameCreatorText } from "./romanization-view";
import { applyGeniusLyrics, type CreatorLine, type CreatorUnit } from "./ttml-creator-model";
import { learnVoiceColors, type VoiceColorAnswer } from "./voice-suggestions";

type Unit = CreatorUnit & { sung_by?: string; explicit_space?: boolean };
type Line = Omit<CreatorLine, "units"> & { units: Unit[]; sung_by?: string; line_timing?: CreatorLine["lineTiming"] };
type Proposal = { changed: boolean; lines: Line[]; voice_colors?: VoiceColorAnswer };

export function matchesSectionSeed(before: CreatorLine[], after: CreatorLine[]) {
  return before === after || (sameCreatorText(before, after) && after.every((line, i) => {
    const original = before[i];
    return line === original || (line.background === original.background && line.opposite === original.opposite &&
      line.sungBy === original.sungBy && line.voiceColors === original.voiceColors &&
      (line.units === original.units || line.units.every((unit, j) => unit.sungBy === original.units[j].sungBy)));
  }));
}

// A proposal may move words between lines, including across empty lines.
// Compare the timing sequence in order without flattening either draft.
function matchDraftUnits(lines: CreatorLine[], proposed: Line[]) {
  let line = 0;
  let index = 0;
  function next() {
    while (line < lines.length) {
      const units = lines[line].units;
      if (index < units.length) return units[index++];
      line++;
      index = 0;
    }
  }
  for (const { units } of proposed) {
    for (const unit of units) {
      const original = next();
      if (!original || unit.start !== original.start || unit.end !== original.end) return false;
      // The API can move a word to a new line. Keep its local case choice.
      if (original.explicitLowercase && original.text.toLowerCase() === unit.text.toLowerCase()) {
        unit.text = original.text;
        unit.explicitLowercase = true;
      }
    }
  }
  return next() === undefined;
}

// Keep draft-only casing out of the API payload.
function sendUnit({ sungBy, explicitSpace, explicitLowercase: _local, ...unit }: CreatorUnit) {
  const result: Unit = unit;
  result.sung_by = sungBy;
  result.explicit_space = explicitSpace;
  return result;
}

function readUnit({ sung_by, explicit_space, ...unit }: Unit) {
  unit.sungBy = sung_by;
  unit.explicitSpace = explicit_space;
  return unit;
}

async function requestAlignment(lines: CreatorLine[], genius: string) {
  // Remote alignment expects complete ranges. Keep an in-progress line tap local.
  if (!hasLyssnaSession() || lines.some(line => line.lineTiming && line.lineTiming.end === undefined))
    return applyGeniusLyrics(lines, genius);
  const response = await lyssnaAccountRequest("/v1/genius/align", {
    mode: "lyrics", genius_text: genius,
    lines: lines.map(({ units, sungBy, lineTiming, ...line }) => ({
      ...line, sung_by: sungBy, line_timing: lineTiming,
      units: units.map(sendUnit),
    })),
  });
  if (!response?.ok) return applyGeniusLyrics(lines, genius);
  const proposal: Proposal = await response.json();
  learnVoiceColors(proposal.voice_colors);
  if (!proposal.changed) return;
  if (!proposal.lines.length || !matchDraftUnits(lines, proposal.lines)) return applyGeniusLyrics(lines, genius);
  return proposal.lines.map(({ units, sung_by, line_timing, ...line }) => ({
    ...line, background: !!line.background, opposite: !!line.opposite, sungBy: sung_by, lineTiming: line_timing,
    units: units.map(readUnit),
  }));
}

export function alignGeniusLyrics(lines: CreatorLine[], genius: string) {
  return requestAlignment(lines, genius).catch(() => applyGeniusLyrics(lines, genius));
}
