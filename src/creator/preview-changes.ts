import { voicesOf } from "./song-parts";
import type { CreatorLine, CreatorUnit } from "./ttml-creator-model";
import { sameVoiceColors } from "./voice-palette";

function sameStarts(before: CreatorUnit["romanStarts"], after: CreatorUnit["romanStarts"]) {
  if (before === after) return true;
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length !== after.length) return false;
    let i = 0;
    while (i < before.length && before[i] === after[i]) i++;
    if (i === before.length) return true;
  }
  // Legacy drafts compare holes and nonfinite starts as null.
  return JSON.stringify(before) === JSON.stringify(after);
}

/** Section labels and their singer assignments alone don't replace live lyrics on close. */
export function lyricsDifferForPreview(before: CreatorLine[], after: CreatorLine[]): boolean {
  if (before === after) return false;
  if (before.length !== after.length) return true;

  // Only a switch of sides needs the default singers from the headings.
  let beforeSinger: string | undefined, afterSinger: string | undefined;
  let beforeVoice: string | undefined, afterVoice: string | undefined;
  for (let index = 0; index < after.length; index++) {
    const line = after[index];
    const original = before[index];
    if (original.part && beforeSinger !== original.singer) {
      beforeSinger = original.singer;
      beforeVoice = undefined;
    }
    if (line.part && afterSinger !== line.singer) {
      afterSinger = line.singer;
      afterVoice = undefined;
    }
    if (original === line) continue;
    if (!sameVoiceColors(original.voiceColors, line.voiceColors)) return true;
    if (original.direction !== line.direction || original.background !== line.background || original.translation !== line.translation ||
        original.romanization !== line.romanization || original.units.length !== line.units.length) return true;
    if (original.lineTiming?.start !== line.lineTiming?.start || original.lineTiming?.end !== line.lineTiming?.end) return true;
    if (!!original.opposite !== !!line.opposite) {
      if (beforeSinger) beforeVoice ??= voicesOf(beforeSinger)[0];
      if (afterSinger) afterVoice ??= voicesOf(afterSinger)[0];
      if ((original.sungBy ?? beforeVoice) === (line.sungBy ?? afterVoice)) return true;
    }
    if (original.units === line.units) continue;
    for (let at = 0; at < line.units.length; at++) {
      const prior = original.units[at], unit = line.units[at];
      if (prior === unit) continue;
      if (prior.text !== unit.text || prior.joined !== unit.joined ||
          prior.start !== unit.start || prior.end !== unit.end || prior.roman !== unit.roman ||
          prior.romanSpaced !== unit.romanSpaced || !sameStarts(prior.romanStarts, unit.romanStarts)) return true;
    }
  }
  return false;
}
