import { preventDefault } from "../listen";
import { useState, type CSSProperties } from "react";

export function SliderReset({ label, disabled, onClick }: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return <button type="button" className="settings-range-reset" aria-label={`Reset ${label}`}
    disabled={disabled} onClick={onClick}>Reset</button>;
}

export function SettingsRange({ label, value, min, max, step = 1, unit = "", signed, disabled, canReset, onChange, onReset }: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  signed?: boolean;
  disabled?: boolean;
  canReset: boolean;
  onChange: (value: number, source: "slider" | "typed") => void;
  onReset: () => void;
}) {
  const [typed, setTyped] = useState<string>();
  const precision = String(step).split(".")[1]?.length ?? 0;
  const display = `${signed && value > 0 ? "+" : ""}${precision ? value.toFixed(precision) : value}`;
  const clamped = Math.min(max, Math.max(min, value));
  const fill = ((clamped - min) / (max - min)) * 100;

  function commit() {
    if (typed === undefined) return;
    setTyped(undefined);
    const text = typed.trim();
    const number = Number(text);
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) || !Number.isFinite(number)) return;
    const snapped = min + Math.round((number - min) / step) * step;
    const next = Math.min(max, Math.max(min, Number(snapped.toFixed(precision))));
    onChange(next, "typed");
  }

  return <span className="settings-range">
    <SliderReset label={label} disabled={disabled || !canReset} onClick={onReset} />
    <input type="range" aria-label={label} aria-valuetext={`${display}${unit}`} min={min} max={max} step={step}
      value={clamped} disabled={disabled} style={{ "--fill": `${fill}%` } as CSSProperties}
      onChange={(event) => onChange(event.currentTarget.valueAsNumber, "slider")} />
    <label className="settings-range-value">
      <input type="text" inputMode="decimal" aria-label={`${label} value`} disabled={disabled}
        value={typed ?? display} onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setTyped(event.currentTarget.value)} onBlur={commit} onKeyDown={(event) => {
          if (event.key === "Enter") {
            preventDefault(event);
            event.currentTarget.blur();
          } else if (event.key === "Escape" && typed !== undefined) {
            preventDefault(event);
            setTyped(undefined);
          }
        }} />
      {unit && <span aria-hidden="true">{unit}</span>}
    </label>
  </span>;
}
