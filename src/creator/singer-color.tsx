import { rgbBytes, rgbHex } from "../color";
import { clamp01 } from "../unit-interval";
import { useLatest } from "../component-refs";
import { preventDefault } from "../listen";
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Pipette, RotateCcw, X } from "lucide-react";
import { useCreatorEnvironment } from "./environment";
import { validVoiceColor, type StoredVoiceColor, type VoiceSuggestion } from "./voice-palette";
import { saveVoiceColor, clearVoiceColor } from "./voice-suggestions";

const presets = ["#ff808b", "#ffa567", "#ffda68", "#87e39a", "#54ded6", "#68baff", "#b59bff", "#ff95d3"];
function fromHex(hex: string, fallbackHue = 0) {
  const [r, g, b] = rgbBytes(hex).map(channel => channel / 255);
  const v = Math.max(r, g, b);
  const delta = v - Math.min(r, g, b);
  if (!delta) return { h: fallbackHue, s: 0, v };
  const sector = v === r ? (g - b) / delta : v === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: (sector * 60 + 360) % 360, s: delta / v, v };
}

function toHex({ h, s, v }: ReturnType<typeof fromHex>) {
  const channel = (offset: number) => {
    const k = (offset + h / 60) % 6;
    return Math.round(255 * v * (1 - s * clamp01(Math.min(k, 4 - k))));
  };
  return rgbHex(channel(5), channel(3), channel(1));
}

export function SingerColor({ name, color, automatic, suggestion, suggested, artist, notify, onReset, onChange, onClose }: {
  suggestion?: VoiceSuggestion;
  suggested: boolean;
  artist?: { name: string; stored?: StoredVoiceColor };
  notify(message: string, error?: boolean): void;
  onReset(): void;
  name: string;
  color?: string | null;
  automatic: string;
  onChange(color: string | null): void;
  onClose(): void;
}) {
  const { view } = useCreatorEnvironment();
  const panel = useRef<HTMLDivElement>(null);
  const system = useRef<HTMLInputElement>(null);
  const hex = color || (suggested && suggestion?.color) || automatic;
  const [saving, setSaving] = useState(false);
  const changeDefault = async (name: string, pick?: string) => {
    setSaving(true);
    try {
      if (pick) await saveVoiceColor(name, pick);
      else await clearVoiceColor(name);
      notify(`${pick ? "Saved" : "Cleared"} ${name}'s default color.`);
    } catch (error) { notify(String(error), true); }
    finally { setSaving(false); }
  };
  const resetLabel = color && suggestion ? "Restore suggested color" : "Restore automatic color";
  const [hsv, setHsv] = useState(() => fromHex(hex));
  const [draft, setDraft] = useState<string>();
  useLayoutEffect(() => {
    if (!color) setHsv(fromHex(hex));
  }, [hex, color]);
  const close = useLatest(onClose);
  useLayoutEffect(() => {
    let startedInside = false;
    const press = (event: PointerEvent) => {
      startedInside = !!panel.current && event.composedPath().includes(panel.current);
    };
    // Wait until click so collapsing the panel doesn't move the pressed control.
    const outside = (event: MouseEvent) => {
      if (startedInside && event.detail > 0) return;
      if (event.composedPath().some(node => node === panel.current ||
        (node instanceof view.Element && node.matches(".ttml-singer-swatch")))) return;
      close.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      close.current();
    };
    view.addEventListener("pointerdown", press, true);
    view.addEventListener("click", outside, true);
    view.addEventListener("keydown", escape, true);
    return () => {
      view.removeEventListener("pointerdown", press, true);
      view.removeEventListener("click", outside, true);
      view.removeEventListener("keydown", escape, true);
    };
  }, [view]);
  const choose = (value: string | null) => {
    setDraft(undefined);
    setHsv(fromHex(value || automatic, hsv.h));
    onChange(value);
  };
  const adjust = (next: typeof hsv) => {
    setHsv(next);
    setDraft(undefined);
    onChange(toHex(next));
  };
  const sample = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    adjust({ ...hsv, s: clamp01((event.clientX - rect.left) / rect.width), v: clamp01(1 - (event.clientY - rect.top) / rect.height) });
  };
  return <div className="ttml-singer-color" role="group" aria-label={`Color for ${name}`} ref={panel}>
    <div className="ttml-color-field" style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        sample(event);
      }}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) sample(event);
      }}>
      <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, backgroundColor: hex }} />
    </div>
    <div className="ttml-color-controls">
      <div className="ttml-color-row">
        <strong title={name}>{name}</strong>
        <button type="button" title={resetLabel} aria-label={resetLabel}
          disabled={!color && !suggested} onClick={() => { setDraft(undefined); onReset(); }}><RotateCcw size={14} /></button>
        <button type="button" aria-label="Close color picker" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="ttml-color-row ttml-color-presets">
        {presets.map(value => <button type="button" key={value} title={value} aria-label={`Use ${value}`}
          aria-pressed={hex === value} style={{ backgroundColor: value }} onClick={() => choose(value)}>
          {hex === value && <Check size={13} />}
        </button>)}
      </div>
      <input type="range" className="ttml-color-hue" aria-label="Hue" min={0} max={360} value={hsv.h}
        onChange={event => adjust({ ...hsv, h: event.currentTarget.valueAsNumber })} />
      <div className="ttml-color-row">
        <i className="ttml-color-preview" style={{ backgroundColor: hex }} />
        <input aria-label="Hex color" className="ttml-color-hex" spellCheck={false} value={draft ?? hex}
          onFocus={event => event.currentTarget.select()} onBlur={() => setDraft(undefined)}
          onKeyDown={event => {
            if (event.key === "Enter") {
              preventDefault(event);
              event.currentTarget.blur();
            }
          }}
          onChange={event => {
            const value = event.currentTarget.value.trim();
            setDraft(value);
            const next = value.startsWith("#") ? value : "#" + value;
            if (validVoiceColor(next)) choose(next.toLowerCase());
          }} />
        <button type="button" title="Open system color picker" aria-label="Open system color picker"
          onClick={() => system.current?.click()}><Pipette size={16} /></button>
        <input ref={system} type="color" hidden value={hex} onChange={event => choose(event.currentTarget.value)} />
      </div>
    </div>
    {!color && suggestion && <div className="ttml-color-suggestion">
      <i className="ttml-color-preview" style={{ backgroundColor: suggestion.color }} />
      <span>{suggestion.from.length > 1 ? "Blended from " + suggestion.from.join(" & ") : "Suggested for " + suggestion.from[0]}</span>
      <button type="button" title="Keep this color for this song" onClick={() => choose(suggestion.color)}>{suggested ? "Keep" : "Use"}</button>
      {suggested && <button type="button" onClick={onReset}>Reset</button>}
    </div>}
    {artist && (artist.stored || color) && <div className="ttml-color-suggestion">
      {color && color !== artist.stored?.color && <button type="button" disabled={saving}
        title="Suggest this color across Lyssna for every song by this artist"
        onClick={() => void changeDefault(artist.name, color)}>Save as {artist.name}'s default</button>}
      {artist.stored && <button type="button" disabled={saving}
        onClick={() => void changeDefault(artist.name)}>Clear {artist.name}'s default</button>}
    </div>}
  </div>;
}
