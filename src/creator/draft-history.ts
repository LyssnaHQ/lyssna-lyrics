import type { DraftAssist } from "./assist";
import { sameCreatorText } from "./romanization-view";
import type { CreatorLine, Cursor, MetaEntry } from "./ttml-creator-model";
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
