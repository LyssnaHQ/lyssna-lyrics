import {
  memo,
  type Dispatch,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import { Plus, Trash2 } from "lucide-react";
import { cancelEvent, preventDefault } from "../listen";
import { MODIFIER } from "../platform";
import { appendWords, clampCursor, removeLine, type CreatorLine, type Cursor } from "./ttml-creator-model";

type RowActions = {
  lines: CreatorLine[];
  setCursor: Dispatch<SetStateAction<Cursor>>;
  restructure(lines: CreatorLine[]): void;
  setStructure(lines: CreatorLine[]): void;
  textRedoField: RefObject<HTMLInputElement | undefined>;
  pickLine(event: MouseEvent<HTMLButtonElement>, index: number): void;
  dragLines(event: DragEvent, index: number): void;
  flagLine(index: number, key: "background" | "opposite"): void;
  addBlankLine(index: number): void;
};

type Props = {
  index: number;
  locked: boolean;
  actions: RefObject<RowActions>;
};

function editWords(event: KeyboardEvent<HTMLInputElement>, index: number, actions: RowActions) {
  if (event.nativeEvent.isComposing) return;
  const { lines, setStructure, setCursor, textRedoField } = actions;
  const box = event.currentTarget;
  if (event.key === "Escape") box.blur();
  if (event.key === "Backspace" && !box.value && !lines[index].units.length && lines.length > 1) {
    preventDefault(event);
    const next = removeLine(lines, index);
    setStructure(next);
    setCursor(clampCursor(next, { line: Math.max(0, index - 1), unit: 0 }));
    return;
  }
  if (event.key !== "Enter") return;
  cancelEvent(event);
  const next = appendWords(lines, index, box.value);
  box.value = "";
  textRedoField.current = undefined;
  if (next !== lines) setStructure(next);
}

// Playback can update many times between edits. Read the latest committed
// commands only on interaction so the controls can skip those updates.
export const RowInputs = memo(function RowInputs({ index, locked, actions, picked }: Props & { picked: boolean }) {
  return <>
    <input dir="auto" className="ttml-chip-add" aria-label={`Add words to line ${index + 1}`}
      placeholder="Type word here" spellCheck={false}
      onFocus={() => actions.current.setCursor(at => at.line === index ? at : { line: index, unit: 0 })}
      onKeyDown={event => editWords(event, index, actions.current)} />
    <button type="button" className="ttml-line-select" aria-label={`Select line ${index + 1}`} aria-pressed={picked}
      title={`Select line. Shift-click to select a range. ${MODIFIER}-click to add or remove it.`}
      draggable={!locked} onDragStart={event => actions.current.dragLines(event, index)}
      onMouseDown={event => {
        if (event.shiftKey || event.ctrlKey || event.metaKey) preventDefault(event);
      }}
      onClick={event => actions.current.pickLine(event, index)} />
  </>;
});

export const RowTools = memo(function RowTools({ index, locked, actions, background, opposite }: Props & {
  background: boolean;
  opposite: boolean;
}) {
  return (
    <div className="ttml-line-tools">
      <button className={background ? "active" : ""} aria-pressed={background} title="Background vocal"
        onClick={() => actions.current.flagLine(index, "background")}>
        Background
      </button>
      <button className={opposite ? "active" : ""} aria-pressed={opposite} title="Duet"
        onClick={() => actions.current.flagLine(index, "opposite")}>
        Duet
      </button>
      <button title="Delete line" aria-label="Delete line" disabled={locked}
        onClick={() => {
          const { lines, restructure } = actions.current;
          restructure(removeLine(lines, index));
        }}>
        <Trash2 size={14} />
      </button>
      <button title="Add line below" aria-label="Add line below" onClick={() => actions.current.addBlankLine(index)}>
        <Plus size={14} />
      </button>
    </div>
  );
});
