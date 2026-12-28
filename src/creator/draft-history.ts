import type { DraftAssist } from "./assist";
import { sameCreatorText } from "./romanization-view";
import type { CreatorLine, Cursor, MetaEntry } from "./ttml-creator-model";
import { sameDraftLine, sameDraftLines } from "./ttml-saves";
import { voicePalette } from "./voice-palette";
import { applyVoicePalette } from "./voice-color-edits";
import type { Lyrics } from "./types";

export type HistoryAction = "undo" | "redo";

interface DraftDetails {
  text: string;
  metadata?: MetaEntry[];
  assist?: DraftAssist;
  appleOriginal?: Lyrics["appleOriginal"];
}

interface Revision {
  lines: CreatorLine[];
  assist?: DraftAssist;
  timingCursor?: Cursor;
  structure?: boolean;
  draft?: DraftDetails;
}

// The live draft also references review state. Only retain editable fields.
function details({ text, metadata, assist, appleOriginal }: DraftDetails): DraftDetails {
  return { text, metadata, assist, appleOriginal };
}

// Repeated snaps can replace a row without changing its saved content.
// Check for heading edits in the same pass, even after a timing change.
export function draftRevision(previous: CreatorLine[], next: CreatorLine[], colors?: ReadonlyMap<string, string>) {
  if (!colors && previous.length === next.length) {
    if (next === previous) return;
    let start = 0, end = next.length;
    while (start < end && previous[start] === next[start]) start++;
    while (end > start && previous[end - 1] === next[end - 1]) end--;
    let changed = false;
    for (let i = start; i < end; i++) {
      const before = previous[i], after = next[i];
      if (before === after) continue;
      if (before.singer !== after.singer || before.voiceColors !== after.voiceColors) {
        colors = voicePalette(previous);
        break;
      }
      changed ||= !sameDraftLine(before, after);
    }
    if (!colors) return changed ? next : undefined;
  }
  // Reattach colors after moving sections, changing singers or importing.
  const painted = applyVoicePalette(next, colors ?? voicePalette(previous));
  return sameDraftLines(previous, painted) ? undefined : painted;
}

// Preserve the previous 200 edits plus the most recent checkpoint.
const capacity = 201;

export function createDraftHistory() {
  const past: Revision[] = [];
  const future: Revision[] = [];
  const stack = (action: HistoryAction) => action === "undo" ? past : future;

  function remember(entry: Revision) {
    if (past.length === capacity) past.shift();
    past.push(entry);
    future.length = 0;
  }

  return {
    remember,
    rememberDraft(lines: CreatorLine[], draft: DraftDetails) {
      remember({ lines, draft: details(draft) });
    },
    clear() {
      past.length = future.length = 0;
    },
    canRestore(action: HistoryAction) {
      return stack(action).length > 0;
    },
    restore(action: HistoryAction, lines: CreatorLine[], draft: DraftDetails, cursor: Cursor, locked: boolean) {
      const from = stack(action);
      const entry = from.at(-1);
      if (!entry || (locked && (entry.draft || (!entry.structure && !sameCreatorText(lines, entry.lines))))) return;

      from.pop();
      const to = action === "undo" ? future : past;
      to.push({
        lines,
        assist: draft.assist,
        structure: entry.structure,
        timingCursor: entry.timingCursor && cursor,
        draft: entry.draft && details(draft),
      });
      return entry;
    },
  };
}
