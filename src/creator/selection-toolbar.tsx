import { memo, type KeyboardEvent } from "react";
import { noLines } from "./creator-selection";
import { Trash2 } from "lucide-react";
import { type CreatorLine, clearLines, removeLines, setLineFlag, shiftLines } from "./ttml-creator-model";

interface Props {
  lines: CreatorLine[];
  picked: ReadonlySet<number>;
  setPicked: (picked: ReadonlySet<number>) => void;
  setLines: (lines: CreatorLine[]) => void;
  restructure: (lines: CreatorLine[]) => void;
  selectAllLines: () => void;
  textLocked: boolean;
  shiftInput: string;
  setShiftInput: (value: string) => void;
  leaveField: (event: KeyboardEvent<HTMLInputElement>) => void;
}

export const SelectionToolbar = memo(function SelectionToolbar({
  lines, picked, setPicked, setLines, restructure, selectAllLines, textLocked, shiftInput, setShiftInput, leaveField,
}: Props) {
  const shiftBy = Number(shiftInput);
  let background = true;
  let duet = true;
  for (const index of picked) {
    const line = lines[index];
    if (!line?.background) background = false;
    if (!line?.opposite) duet = false;
    if (!background && !duet) break;
  }
  function flagButton(key: "background" | "opposite", label: string, active: boolean) {
    return (
      <button
        className={active ? "active" : ""}
        aria-pressed={active}
        onClick={() => setLines(setLineFlag(lines, picked, key, !active))}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="ttml-pick-bar" role="toolbar" aria-label="Selected lines">
      <strong>
        {picked.size} line{picked.size === 1 ? "" : "s"} selected
      </strong>
      {flagButton("background", "Background", background)}
      {flagButton("opposite", "Duet", duet)}
      <label className="ttml-offset">
        Shift
        <input
          type="number"
          step={10}
          value={shiftInput}
          aria-label="Shift selected lines by milliseconds"
          onKeyDown={event => {
            if (event.key === "Enter") leaveField(event);
          }}
          onChange={event => setShiftInput(event.currentTarget.value)}
        />
        ms
      </label>
      <button
        disabled={!shiftBy}
        onClick={() => setLines(shiftLines(lines, picked, shiftBy))}
      >
        Shift timing
      </button>
      <button onClick={() => setLines(clearLines(lines, picked))}>
        Clear timing
      </button>
      <button
        className="danger"
        disabled={textLocked}
        onClick={() => restructure(removeLines(lines, picked))}
      >
        <Trash2 size={14} />
        Delete
      </button>
      <span className="ttml-pick-end">
        <button onClick={selectAllLines}>
          Select all
        </button>
        <button onClick={() => setPicked(noLines)}>Deselect</button>
      </span>
    </div>
  );
});
