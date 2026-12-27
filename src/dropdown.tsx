import { isString } from "./value-types";
import { focusWithoutScroll } from "./focus";
import { cancelEvent, listen, preventDefault, stopPropagation } from "./listen";
import { Children, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useAnchoredPopover } from "./anchored-popover";

type Props = {
  value: string | number | undefined;
  onChange(value: string): void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  "aria-label": string;
  "aria-busy"?: boolean;
};

type Option = { id: string; label: string; disabled?: boolean; title?: string };

function dropdownOptions(children: ReactNode, value: Props["value"]) {
  const options: Option[] = [];
  type OptionProps = { value?: string | number; children: ReactNode; disabled?: boolean; title?: string };
  const add = (child: ReactNode) => {
    if (!isValidElement<OptionProps>(child)) return;
    const { value, children: text, disabled, title } = child.props;
    const label = isString(text) ? text : Children.toArray(text).join("");
    options.push({ id: String(value ?? label), label, disabled, title });
  };
  // Read flat lists directly. React can traverse nested options without cloning them.
  if (Array.isArray(children) && children.every(isValidElement)) children.forEach(add);
  else Children.forEach(children, add);
  const id = String(value);
  const selected = options.find(item => item.id === id) ?? options[0];
  return { selected, choices: options.filter(item => item !== selected && !item.disabled) };
}

// Keep the same option declarations as a select, including conditional options
// and numeric values. The chosen row stays in place when the list expands.
export function Dropdown({ value, onChange, children, className = "", disabled, ...aria }: Props) {
  const { selected, choices } = useMemo(() => dropdownOptions(children, value), [children, value]);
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
    tabIndex={unavailable ? -1 : 0} title={selected?.title ?? selected?.label}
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
        else if (current) choose(current.id);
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
        const index = choices.findIndex(item => item.label.toLowerCase().startsWith(query));
        if (index !== -1) setActive(index);
      } else return;
      cancelEvent(event);
    }}>
    <span className="lyssna-dropdown-value">{selected?.label}</span>
    <ChevronDown size={14} aria-hidden="true" />
    {open && <span ref={list} id={id} popover="manual" role="listbox" aria-label={aria["aria-label"]}
      className="lyssna-dropdown-list" onPointerDown={preventDefault}
      onToggle={stopPropagation}
      onClick={stopPropagation}>
      {choices.map((item, i) => <span key={item.id} id={`${id}-${i}`} role="option"
        aria-selected={active === i} title={item.title ?? item.label}
        onClick={() => choose(item.id)}>{item.label}</span>)}
    </span>}
  </span>;
}
