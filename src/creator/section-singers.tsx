import { useRef, useState, type DragEvent } from "react";
import { GripVertical, X } from "lucide-react";
import { singerSeparator, voicesOf } from "./song-parts";

export interface SingerBox {
  id: number;
  original?: string;
  name: string;
}

export function SectionSingers({ boxes, onChange }: {
  boxes: SingerBox[];
  onChange: (boxes: SingerBox[]) => void;
}) {
  const nextId = useRef(boxes.length);
  const [drag, setDrag] = useState<number>();
  const [drop, setDrop] = useState<number>();
  const end = () => { setDrag(undefined); setDrop(undefined); };
  const move = (from: number, before: number) => {
    const next = boxes.slice();
    const [box] = next.splice(from, 1);
    next.splice(before > from ? before - 1 : before, 0, box);
    onChange(next);
  };
  const boundary = (event: DragEvent, index: number) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return index + Number(event.clientX > rect.left + rect.width / 2);
  };
  const add = (text: string) => {
    const names = voicesOf(text);
    if (names.length) onChange([...boxes, ...names.map(name => ({ id: nextId.current++, name }))]);
  };
  const remove = (id: number) => onChange(boxes.filter(box => box.id !== id));
  return <div className="ttml-field ttml-singers" role="group" aria-label="Singers">
    Singers
    <div className="ttml-singer-list" onDragEnd={end}
      onDragOver={event => {
        if (drag === undefined) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (event.target === event.currentTarget) setDrop(boxes.length);
      }}
      onDrop={event => {
        if (drag === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        move(drag, drop ?? boxes.length);
        end();
      }}>
      {boxes.map(({ id, name }, index) => (
        <div key={id} className="ttml-singer-item" onDragOver={event => {
          if (drag !== undefined) setDrop(boundary(event, index));
        }}>
          {index > 0 && <span className="ttml-singer-separator">{singerSeparator(index, boxes.length)}</span>}
          <div className="ttml-singer-box" data-dragging={drag === index || undefined}
            data-drop={drop === index ? "before" : drop === boxes.length && index === boxes.length - 1 ? "after" : undefined}>
            <button type="button" draggable className="ttml-singer-grip"
              aria-label={`Move ${name}`} title="Drag to reorder or use the left and right arrow keys"
              onDragStart={event => {
                event.stopPropagation();
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("application/x-lyssna-singer", String(id));
                event.dataTransfer.setDragImage(event.currentTarget.parentElement!, 12, 14);
                setDrag(index);
              }}
              onKeyDown={event => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                move(index, event.key === "ArrowLeft" ? Math.max(0, index - 1) : index + 2);
              }}><GripVertical size={14} /></button>
            <input aria-label={`Singer ${index + 1}`} dir="auto" value={name}
              style={{ width: `${Math.max(3, name.length + 1)}ch` }}
              onChange={event => onChange(boxes.map(box => box.id === id ? { ...box, name: event.target.value } : box))} />
            <button type="button" aria-label={`Remove ${name}`} onClick={() => remove(id)}><X size={13} /></button>
          </div>
        </div>
      ))}
      <input name="newSinger" className="ttml-singer-add" aria-label="Add singer" placeholder="Add singer" dir="auto"
        onDragOver={() => { if (drag !== undefined) setDrop(boxes.length); }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== ",")) return;
          event.preventDefault();
          add(event.currentTarget.value);
          event.currentTarget.value = "";
        }}
        onPaste={event => {
          const text = event.clipboardData.getData("text/plain");
          if (event.currentTarget.value || !/[,\n&]/.test(text)) return;
          event.preventDefault();
          add(text.replace(/\r?\n/g, ", "));
        }} />
    </div>
    <small>Press Enter to add a singer. Drag to reorder. Names in one box sing together.</small>
  </div>;
}
