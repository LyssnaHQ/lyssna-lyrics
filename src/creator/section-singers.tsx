import { Fragment, useMemo, useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { cachedLyssnaProfile, subscribeLyssnaAccount } from "../lyssna-account";
import { readActAs, subscribeActAs } from "../lyssna-act-as";
import { canReview } from "./review-api";
import { GripVertical, X } from "lucide-react";
import { SingerColor } from "./singer-color";
import { SuggestionInput } from "../suggestion-input";
import { useCreatorEnvironment } from "./environment";
import { artistNames, singerList, singerSeparator, voicesOf } from "./song-parts";
import { artistKey, suggestVoiceColors, voiceKey } from "./voice-palette";
import { headingVoices, useStoredVoiceColors, useVoiceColorFetch } from "./voice-suggestions";
import { headingArtists, resolveSongVoices, type HeadingVoice } from "../lyssna/voice-colors";
import type { CreatorLine } from "./ttml-creator-model";

export interface SingerBox {
  id: number;
  original?: string;
  name: string;
  /** Null explicitly restores the automatic color. */
  color?: string | null;
  automatic?: boolean;
}

export function boxColor(box: SingerBox, colors: ReadonlyMap<string, string>) {
  if (box.color !== undefined) return box.color;
  return colors.get(voiceKey(box.name)) ?? (box.original && colors.get(voiceKey(box.original)));
}

// A shared vocal and its solo parts have separate timing and color assignments.
// Only collapse the heading when one group covers the whole section.
function sharedVoice<T extends { name: string }>(voices: readonly T[]) {
  const groups = voices.filter(voice => artistNames(voice.name).length > 1);
  if (groups.length !== 1) return;
  const members = new Set(artistNames(groups[0].name).map(artistKey));
  return voices.every(voice => voice === groups[0] || members.has(artistKey(voice.name))) ? groups[0] : undefined;
}

export function SectionSingerHeading({ voices }: { voices: readonly HeadingVoice[] }) {
  const shared = sharedVoice(voices);
  const solos = shared && new Map(voices.map(voice => [artistKey(voice.name), voice.rgb]));
  const artists = headingArtists(shared ? [shared] : voices);
  return <>{artists.map(({ name, before, rgb }, index) => (
    <Fragment key={index}>
      {shared && index > 0 ? <span style={{ color: `rgb(${shared.rgb})` }}> &amp; </span> : before}
      <span style={{ color: `rgb(${solos?.get(artistKey(name)) ?? rgb})` }}>{name}</span>
    </Fragment>
  ))}</>;
}

export function SectionSingers({ boxes, lines, sectionIndex, artists, colors, uri, applySuggestions, notify, onChange }: {
  uri: string;
  applySuggestions: boolean;
  notify(message: string, error?: boolean): void;
  boxes: SingerBox[];
  lines: CreatorLine[];
  sectionIndex: number;
  artists: readonly { name: string }[];
  colors: ReadonlyMap<string, string>;
  onChange: (boxes: SingerBox[]) => void;
}) {
  const { view } = useCreatorEnvironment();
  const [query, setQuery] = useState("");
  const [editingColor, setEditingColor] = useState<number>();
  const active = boxes.find(box => box.id === editingColor);
  const reviewer = useSyncExternalStore(subscribeLyssnaAccount, () => canReview(cachedLyssnaProfile()?.role));
  const acting = useSyncExternalStore(subscribeActAs, () => !!readActAs());
  const voices = useMemo(() => [...headingVoices(lines.filter((_, i) => i !== sectionIndex)),
    ...boxes.map(box => box.name.trim()).filter(Boolean)], [lines, sectionIndex, boxes]);
  useVoiceColorFetch(voices);
  const { stored, dismissed } = useStoredVoiceColors(uri);
  const suggestions = useMemo(() => {
    const picked = new Map(colors);
    const down = new Set(dismissed);
    for (const box of boxes) {
      const key = voiceKey(box.name);
      const color = boxColor(box, colors);
      if (color) picked.set(key, color);
      else picked.delete(key);
      if (box.automatic) down.add(key);
      else if (box.automatic === false) down.delete(key);
    }
    return suggestVoiceColors(voices, picked, stored, down);
  }, [voices, boxes, colors, stored, dismissed]);
  const suggested = (box: SingerBox) => applySuggestions && !boxColor(box, colors) &&
    !(box.automatic ?? dismissed.has(voiceKey(box.name))) && suggestions.has(voiceKey(box.name));
  const members = active ? artistNames(active.name) : [];
  const artist = reviewer && !acting && members.length === 1 && new Set(voices.map(voiceKey)).size > 1 ? members[0] : undefined;
  const names = singerList(boxes.map(box => box.name.trim()).filter(Boolean));
  const automatic = useMemo(() => {
    const sections = lines.flatMap((line, index) => index === sectionIndex
      ? [{ section: line.part || "New", section_singer: names }]
      : line.part ? [{ section: line.part, section_singer: line.singer }] : []);
    const palette = new Map<string, string>();
    for (const line of resolveSongVoices(sections)) {
      for (const { name, rgb } of line.headingVoices ?? []) {
        palette.set(voiceKey(name), "#" + rgb.split(" ").map(n => Number(n).toString(16).padStart(2, "0")).join(""));
      }
    }
    return palette;
  }, [lines, names, sectionIndex]);
  const options = useMemo(() => {
    const seen = new Set(boxes.map(box => box.name.trim().toLowerCase()));
    const names: string[] = [];
    const include = (name?: string) => {
      if (!name) return;
      for (const value of [name, ...artistNames(name)]) {
        if (seen.has(value.toLowerCase())) continue;
        seen.add(value.toLowerCase());
        names.push(value);
      }
    };
    for (const line of lines) {
      if (line.singer) voicesOf(line.singer).forEach(include);
      include(line.sungBy);
      for (const unit of line.units) include(unit.sungBy);
    }
    for (const artist of artists) include(artist.name);
    return names;
  }, [artists, boxes, lines]);
  const nextId = useRef(boxes.length);
  const shared = sharedVoice(boxes);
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
  const add = (names: string[]) => {
    const seen = new Set(boxes.map(box => box.name.trim().toLowerCase()));
    const next = [...boxes];
    for (const name of names) {
      if (seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      next.push({ id: nextId.current++, name });
    }
    onChange(next);
    setQuery("");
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
      {boxes.map((box, index) => {
        const { id, name } = box;
        const color = boxColor(box, colors);
        const members = artistNames(name);
        const swatch = color || (suggested(box) && suggestions.get(voiceKey(name))?.color) || automatic.get(voiceKey(name)) || "#ffffff";
        const displayName = members.map((member, i) => (
          <Fragment key={member}>
            {i > 0 && (box === shared || i === members.length - 1 ? <span style={{ color: swatch }}> &amp; </span> : ", ")}
            {member}
          </Fragment>
        ));
        return (
        <div key={id} className="ttml-singer-item" onDragOver={event => {
          if (drag !== undefined) setDrop(boundary(event, index));
        }}>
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
            <button type="button" className="ttml-singer-swatch" aria-label={`Color for ${name}`}
              title={`Choose a color for ${name} throughout this song`} aria-expanded={editingColor === id}
              disabled={!name.trim()} onClick={() => setEditingColor(editingColor === id ? undefined : id)}
              data-suggested={suggested(box) || undefined}>
              <i style={{ backgroundColor: swatch }} />
            </button>
            <SuggestionInput view={view} label={`Singer ${index + 1}`} dir="auto" value={name}
              openOnFocus="replace" options={options}
              onChange={name => onChange(boxes.map(item => item.id === id ? { ...item, name } : item))}>
              <span className="ttml-singer-label" aria-hidden="true" dir="auto">{displayName}</span>
            </SuggestionInput>
            <button type="button" aria-label={`Remove ${name}`} onClick={() => remove(id)}><X size={13} /></button>
          </div>
          {!shared && index < boxes.length - 1 &&
            <span className="ttml-singer-separator">{singerSeparator(index + 1, boxes.length)}</span>}
        </div>
        );
      })}
      <div className="ttml-singer-add" onDragOver={() => { if (drag !== undefined) setDrop(boxes.length); }}>
        <SuggestionInput view={view} name="newSinger" label="Add singer" placeholder="Add singer"
          openOnFocus value={query} options={options} onChange={setQuery}
          onChoose={name => add([name])} onCommitText={text => add(voicesOf(text))}
          onPaste={event => {
            const text = event.clipboardData.getData("text/plain");
            if (event.currentTarget.value || !/[,\n&]/.test(text)) return;
            event.preventDefault();
            add(voicesOf(text.replace(/\r?\n/g, ", ")));
          }} />
      </div>
    </div>
    {active && <SingerColor key={active.id} name={active.name} color={boxColor(active, colors)}
      automatic={automatic.get(voiceKey(active.name)) || "#ffffff"}
      suggestion={suggestions.get(voiceKey(active.name))} suggested={suggested(active)}
      artist={artist ? { name: artist, stored: stored.get(artistKey(artist)) } : undefined} notify={notify}
      onChange={color => onChange(boxes.map(box => box === active ? { ...box, color, automatic: false } : box))}
      onReset={() => onChange(boxes.map(box => box === active ? { ...box, color: null, automatic: !boxColor(box, colors) } : box))}
      onClose={() => setEditingColor(undefined)} />}
    <small>{active ? "This color applies throughout the song." : "Click a name to replace it. Press Enter to add a singer. Drag to reorder. Click a color to edit it."}</small>
  </div>;
}
