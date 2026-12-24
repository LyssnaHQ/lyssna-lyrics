import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Mouse, Music2, Play } from "lucide-react";
import type { WrappedStory } from "./wrapped-data";
import type { WrappedEntry } from "./wrapped-layout";
import { watchWrappedWheel } from "./wrapped-wheel";
import { pluginAsset } from "./optional-assets";

type Look = { x: number; y: number };
const clampLook = (value: number) => Math.max(-1, Math.min(1, value));
const hotspotPan = .24;
const hotspotPositions: Look[] = [{ x: .28, y: .54 }, { x: .72, y: .67 }];

export function listeningPlacePanorama(story: WrappedStory) {
  const heading = story.lines.findIndex(line => /^your listening place$/i.test(line.text));
  const title = heading < 0 ? undefined : story.lines[heading + 1]?.text;
  return title && /\bboat\b/i.test(title) ? pluginAsset("assets/wrapped-boat.webp") : undefined;
}

export function WrappedPlaceScene({ story, entries, playingUri, panorama, background, onCenterTrack }: {
  story: WrappedStory; entries: WrappedEntry[]; playingUri?: string; panorama?: string;
  background?: ReactNode; onCenterTrack(entry?: WrappedEntry, manual?: boolean): void;
}) {
  const scene = useRef<HTMLElement>(null);
  const look = useRef<Look>({ x: 0, y: 0 });
  const gesture = useRef<{ id: number; origin: Look; camera: Look; moving: boolean }>(undefined);
  const allowClick = useRef(false);
  const pannedAt = useRef(-Infinity);
  const hotspots = useRef<(HTMLButtonElement | null)[]>([]);
  const centered = useRef<string | undefined>(undefined);
  const [explored, setExplored] = useState(false);
  const heading = story.lines.findIndex(line => /^your listening place$/i.test(line.text));
  const title = story.lines[heading + 1]?.text || story.label;
  const description = story.lines[heading + 2]?.text;

  function updateHotspots(manual = false) {
    let nearest: WrappedEntry | undefined;
    let closest = Infinity;
    entries.forEach((entry, index) => {
      const position = hotspotPositions[index];
      const x = position.x + look.current.x * hotspotPan - .5;
      const y = position.y + look.current.y * hotspotPan - .5;
      const distance = Math.hypot(x / .14, y / .18);
      const inFocus = distance <= (centered.current === entry.uri ? 1.12 : .9);
      hotspots.current[index]?.style.setProperty("--spot-opacity", String(inFocus ? 1 : Math.max(.21, .86 - distance * .38)));
      if (entry.uri && inFocus && distance < closest) {
        nearest = entry;
        closest = distance;
      }
    });
    if (nearest?.uri !== centered.current || (manual && nearest)) {
      centered.current = nearest?.uri;
      onCenterTrack(nearest, manual);
    }
  }

  useLayoutEffect(() => updateHotspots());

  function moveCamera(x: number, y: number, manual = false) {
    if (!scene.current) return;
    look.current = { x: clampLook(x), y: clampLook(y) };
    scene.current.style.setProperty("--look-x", String(look.current.x));
    scene.current.style.setProperty("--look-y", String(look.current.y));
    updateHotspots(manual);
  }

  function end(event: PointerEvent<HTMLElement>, completed = false) {
    const drag = gesture.current;
    if (drag?.id !== event.pointerId) return;
    allowClick.current = completed && !drag.moving &&
      Math.hypot(event.clientX - drag.origin.x, event.clientY - drag.origin.y) < 5 &&
      event.timeStamp - pannedAt.current > 250;
    gesture.current = undefined;
    delete event.currentTarget.dataset.dragging;
  }

  const pan = useRef(moveCamera);
  pan.current = moveCamera;
  useLayoutEffect(() => {
    const surface = scene.current;
    if (!surface) return;
    return watchWrappedWheel(surface, (x, y, time) => {
      pannedAt.current = time;
      allowClick.current = false;
      pan.current(look.current.x - x / Math.max(1, surface.clientWidth * .35),
        look.current.y - y / Math.max(1, surface.clientHeight * .35));
      setExplored(true);
    });
  }, []);

  return <article ref={scene} className="wrapped-place-scene" tabIndex={0} aria-label={`${title}. Use arrow keys to look around.`}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
      allowClick.current = false;
      event.stopPropagation();
      gesture.current = { id: event.pointerId, origin: { x: event.clientX, y: event.clientY }, camera: look.current, moving: false };
    }} onPointerMove={event => {
      const drag = gesture.current;
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.origin.x;
      const dy = event.clientY - drag.origin.y;
      if (!drag.moving) {
        if (Math.hypot(dx, dy) < 5) return;
        drag.moving = true;
        event.currentTarget.setPointerCapture(drag.id);
        event.currentTarget.dataset.dragging = "";
        setExplored(true);
      }
      moveCamera(drag.camera.x + dx / Math.max(1, event.currentTarget.clientWidth * .32),
        drag.camera.y + dy / Math.max(1, event.currentTarget.clientHeight * .32));
    }} onPointerUp={event => end(event, true)} onPointerCancel={end} onLostPointerCapture={end}
    onPointerLeave={event => { if (!gesture.current?.moving) end(event); }}
    onClickCapture={event => {
      if (event.detail === 0) return;
      if (!allowClick.current) event.stopPropagation();
      allowClick.current = false;
    }} onContextMenu={event => {
      event.preventDefault();
      event.stopPropagation();
    }} onKeyDown={event => {
      const offsets: Record<string, Look> = {
        ArrowLeft: { x: .2, y: 0 }, ArrowRight: { x: -.2, y: 0 }, ArrowUp: { x: 0, y: .2 }, ArrowDown: { x: 0, y: -.2 },
      };
      const offset = offsets[event.key];
      if (!offset) return;
      event.preventDefault();
      event.stopPropagation();
      moveCamera(look.current.x + offset.x, look.current.y + offset.y);
      setExplored(true);
    }}>
    <div className="wrapped-place-landscape" aria-hidden="true">
      {panorama && <img src={panorama} alt="" draggable={false} />}
      {background}
    </div>
    <div className="wrapped-place-heading">
      <span>Your listening place</span>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    <div className="wrapped-place-hotspots">
      {entries.map((entry, index) => <button type="button" className="wrapped-place-hotspot" key={`${entry.title}:${index}`}
        ref={node => { hotspots.current[index] = node; }}
        style={{ left: `${hotspotPositions[index].x * 100}%`, top: `${hotspotPositions[index].y * 100}%` }}
        aria-label={entry.uri ? `Play ${entry.title}` : entry.title} aria-disabled={!entry.uri || undefined}
        aria-current={entry.uri && entry.uri === playingUri || undefined}
        onClick={() => {
          if (!entry.uri) return;
          const position = hotspotPositions[index];
          moveCamera((.5 - position.x) / hotspotPan, (.5 - position.y) / hotspotPan, true);
          setExplored(true);
        }}>
        <span className="wrapped-place-art">
          {entry.image ? <img src={entry.image} alt="" draggable={false} /> : <Music2 size={19} aria-hidden="true" />}
        </span>
        <span><strong>{entry.title}</strong>{entry.sub && <small>{entry.sub}</small>}</span>
        {entry.uri && <Play size={15} aria-hidden="true" />}
      </button>)}
    </div>
    {!explored && <span className="wrapped-place-explore" aria-hidden="true"><Mouse size={15} /> Drag to look around</span>}
  </article>;
}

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
