import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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

// Keep the same option declarations as a select, including conditional options
// and numeric values. The chosen row stays in place when the list expands.
export function Dropdown({ value, onChange, children, className = "", disabled, ...aria }: Props) {
  const options = Children.toArray(children).flatMap(child => {
    if (!isValidElement<{ value?: string | number; children: ReactNode; disabled?: boolean; title?: string }>(child)) return [];
    const props = child.props;
    const label = Children.toArray(props.children).join("");
    return [{ id: String(props.value ?? label), label, disabled: props.disabled, title: props.title }];
  });
  const selected = options.find(item => item.id === String(value)) ?? options[0];
  const choices = options.filter(item => item !== selected && !item.disabled);
  const trigger = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const search = useRef({ time: 0, query: "" });
  const open = active !== null && !!choices.length && !disabled;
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
    control.ownerDocument.addEventListener("pointerdown", outside, true);
    return () => control.ownerDocument.removeEventListener("pointerdown", outside, true);
  }, [open]);
  function choose(next: string) {
    close();
    onChange(next);
  }
  return <span {...aria} ref={trigger} className={`lyssna-dropdown ${className}`} role="combobox"
    aria-expanded={open} aria-disabled={disabled || !choices.length} aria-controls={open ? id : undefined}
    aria-activedescendant={current ? `${id}-${active}` : undefined}
    tabIndex={disabled || !choices.length ? -1 : 0} title={selected?.title ?? selected?.label}
    onBlur={close} onClick={event => {
      if (disabled || !choices.length) return;
      event.currentTarget.focus({ preventScroll: true });
      if (open) close();
      else setActive(-1);
    }} onKeyDown={event => {
      if (disabled || !choices.length || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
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
      event.preventDefault();
      event.stopPropagation();
    }}>
    <span className="lyssna-dropdown-value">{selected?.label}</span>
    <ChevronDown size={14} aria-hidden="true" />
    {open && <span ref={list} id={id} popover="manual" role="listbox" aria-label={aria["aria-label"]}
      className="lyssna-dropdown-list" onPointerDown={event => event.preventDefault()}
      onToggle={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}>
      {choices.map((item, i) => <span key={item.id} id={`${id}-${i}`} role="option"
        aria-selected={active === i} title={item.title ?? item.label}
        onClick={() => choose(item.id)}>{item.label}</span>)}
    </span>}
  </span>;
}
