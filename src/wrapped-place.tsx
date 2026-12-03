import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, Music2, Play } from "lucide-react";
import type { WrappedEntry } from "./wrapped-layout";

export function WrappedPlaceTracks({ entries, playingUri, onPlay, style }: {
  entries: WrappedEntry[]; playingUri?: string; onPlay(uri: string): void; style: CSSProperties;
}) {
  const [index, setIndex] = useState(0);
  const drag = useRef<{ pointer: number; x: number; y: number; moved: boolean }>(undefined);
  const suppressClick = useRef(false);
  const playing = entries.findIndex(entry => entry.uri && entry.uri === playingUri);

  useEffect(() => { if (playing >= 0) setIndex(playing); }, [playing]);

  function pick(next: number) {
    const entry = entries[next];
    if (!entry) return;
    setIndex(next);
    if (entry.uri) onPlay(entry.uri);
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const from = drag.current;
    if (!from || event.pointerId !== from.pointer) return;
    const dx = event.clientX - from.x;
    if (!from.moved) {
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(event.clientY - from.y)) return;
      from.moved = true;
      event.currentTarget.setPointerCapture(from.pointer);
      event.currentTarget.dataset.dragging = "";
    }
    const atEdge = dx > 0 ? index === 0 : index === entries.length - 1;
    event.currentTarget.style.setProperty("--place-drag", `${dx * (atEdge ? .24 : 1)}px`);
  }

  function finish(event: PointerEvent<HTMLDivElement>, commit = false) {
    const from = drag.current;
    if (!from || event.pointerId !== from.pointer) return;
    drag.current = undefined;
    delete event.currentTarget.dataset.dragging;
    event.currentTarget.style.removeProperty("--place-drag");
    if (!from.moved) return;
    suppressClick.current = commit;
    const dx = event.clientX - from.x;
    if (commit && Math.abs(dx) >= 38) pick(index + (dx < 0 ? 1 : -1));
  }

  return <section className="wrapped-place-tracks" aria-label="Listening place songs" data-playable="" style={style}
    onKeyDown={event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      event.stopPropagation();
      pick(index + (event.key === "ArrowRight" ? 1 : -1));
    }}>
    <div className="wrapped-place-window" onPointerDown={start} onPointerMove={move}
      onPointerLeave={event => { if (!drag.current?.moved) finish(event); }}
      onPointerUp={event => finish(event, true)} onPointerCancel={finish} onLostPointerCapture={finish}
      onClickCapture={event => {
        if (!suppressClick.current || event.detail === 0) return;
        suppressClick.current = false;
        event.stopPropagation();
      }}>
      <div className="wrapped-place-strip" style={{ "--place-index": index } as CSSProperties}>
        {entries.map((entry, at) => <button type="button" key={`${entry.title}:${at}`} className="wrapped-place-song"
          aria-label={entry.uri ? `Play ${entry.title}` : entry.title} aria-current={playing === at || undefined}
          tabIndex={index === at ? 0 : -1} onClick={() => pick(at)}>
          <div className="wrapped-place-art">
            {entry.image ? <img src={entry.image} alt="" draggable={false} /> : <Music2 aria-hidden="true" />}
          </div>
          <span><strong>{entry.title}</strong>{entry.sub && <small>{entry.sub}</small>}</span>
          {entry.uri && <Play size={18} aria-hidden="true" />}
        </button>)}
      </div>
    </div>
    {entries.length > 1 && <div className="wrapped-place-controls">
      <button type="button" aria-label="Previous song" disabled={index === 0} onClick={() => pick(index - 1)}><ChevronLeft size={18} /></button>
      <button type="button" aria-label="Next song" disabled={index === entries.length - 1} onClick={() => pick(index + 1)}><ChevronRight size={18} /></button>
    </div>}
  </section>;
}
