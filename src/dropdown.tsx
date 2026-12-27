import { focusWithoutScroll } from "./focus";
import { cancelEvent, listen, preventDefault, stopPropagation } from "./listen";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useAnchoredPopover } from "./anchored-popover";

export type DropdownOption = readonly [
  value: string | number,
  label: string,
  details?: { disabled?: boolean; title?: string },
];

type Props = {
  value: string | number | undefined;
  onChange(value: string): void;
  options: readonly DropdownOption[];
  className?: string;
  disabled?: boolean;
  "aria-label": string;
  "aria-busy"?: boolean;
};

// The selected row stays in the trigger. Keep disabled placeholders visible
// there, but exclude them from keyboard navigation and the expanded list.
export function Dropdown({ value, onChange, options, className = "", disabled, ...aria }: Props) {
  const { selected, choices } = useMemo(() => {
    const id = String(value);
    const index = options.findIndex(option => String(option[0]) === id);
    const current = Math.max(index, 0);
    return {
      selected: options[current],
      choices: options.filter((option, i) => i !== current && !option[2]?.disabled),
    };
  }, [options, value]);
  const [, label, details] = selected ?? [];
  const unavailable = disabled || !choices.length;
  const trigger = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const search = useRef({ time: 0, query: "" });
  const open = active !== null && !unavailable;
  const current = open ? choices[active] : undefined;
  useAnchoredPopover(window, open, trigger, list, { matchWidth: true, joined: true });
  useLayoutEffect(() => {
    if (open && active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);
  function close() {
    search.current.query = "";
    setActive(null);
  }
  useEffect(() => {
    const control = trigger.current;
    if (!open || !control) return;
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(control)) close();
    };
    return listen(control.ownerDocument, "pointerdown", outside, true);
  }, [open]);
  function choose(next: string) {
    close();
    onChange(next);
  }
  return <span {...aria} ref={trigger} className={`lyssna-dropdown ${className}`} role="combobox"
    aria-expanded={open} aria-disabled={unavailable} aria-controls={open ? id : undefined}
    aria-activedescendant={current ? `${id}-${active}` : undefined}
    tabIndex={unavailable ? -1 : 0} title={details?.title ?? label}
    onBlur={close} onClick={event => {
      if (unavailable) return;
      focusWithoutScroll(event.currentTarget);
      if (open) close();
      else setActive(-1);
    }} onKeyDown={event => {
      if (unavailable || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const key = event.key;
      if (key === "Escape" && open) close();
      else if (key === "Enter" || key === " ") {
        if (!open) setActive(-1);
        else if (current) choose(String(current[0]));
        else close();
      } else if (key === "ArrowDown" || key === "ArrowUp") {
        const next = key === "ArrowDown" ? (active ?? -1) + 1 : (active ?? 0) - 1;
        setActive(next < 0 ? choices.length - 1 : next % choices.length);
      } else if (key === "Home" || key === "End") {
        setActive(key === "Home" ? 0 : choices.length - 1);
      } else if (key.length === 1 && !event.altKey) {
        const now = performance.now();
        const query = (now - search.current.time < 650 ? search.current.query : "") + key.toLowerCase();
        search.current = { time: now, query };
        const index = choices.findIndex(([, text]) => text.toLowerCase().startsWith(query));
        if (index !== -1) setActive(index);
      } else return;
      cancelEvent(event);
    }}>
    <span className="lyssna-dropdown-value">{label}</span>
    <ChevronDown size={14} aria-hidden="true" />
    {open && <span ref={list} id={id} popover="manual" role="listbox" aria-label={aria["aria-label"]}
      className="lyssna-dropdown-list" onPointerDown={preventDefault}
      onToggle={stopPropagation}
      onClick={stopPropagation}>
      {choices.map(([key, text, details], i) => <span key={key} id={`${id}-${i}`} role="option"
        aria-selected={active === i} title={details?.title ?? text}
        onClick={() => choose(String(key))}>{text}</span>)}
    </span>}
  </span>;
}
