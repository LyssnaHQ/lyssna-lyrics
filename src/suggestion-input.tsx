import { useId, useLayoutEffect, useRef, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { useAnchoredPopover } from "./anchored-popover";

type SuggestionInputProps = Pick<ComponentPropsWithoutRef<"input">,
  "id" | "className" | "required" | "autoFocus" | "disabled" | "placeholder" | "maxLength" |
  "aria-invalid" | "aria-describedby" | "name" | "onPaste" | "dir"> & {
  view: Window;
  label: string;
  value: string;
  selected?: string;
  options: readonly string[];
  optionKey?: (value: string) => string;
  onChange(value: string): void;
  onChoose?(value: string): void;
  onCommitText?(value: string): void;
  openOnFocus?: boolean | "replace";
  onFinish?(value?: string): void;
  children?: ReactNode;
};

const lowercase = (value: string) => value.toLowerCase();

export function SuggestionInput({ view, label, value, selected = value, options, optionKey = lowercase,
  onChange, onChoose = onChange, onFinish, onCommitText, openOnFocus, children, disabled, ...inputProps }: SuggestionInputProps) {
  const id = useId();
  const control = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string>();
  const [active, setActive] = useState(-1);
  const adding = openOnFocus === true;
  const filter = optionKey((adding ? value : query)?.trim() ?? "");
  const matches = options.filter(option => optionKey(option).includes(filter));
  const expanded = !disabled && open && matches.length > 0;
  const highlighted = expanded ? matches[active] : undefined;
  useAnchoredPopover(view, expanded, openOnFocus ? control : input, list, { matchWidth: true, joined: true });
  useLayoutEffect(() => {
    if (highlighted !== undefined) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [highlighted, active]);

  function close() {
    setOpen(false);
    setQuery(undefined);
    setActive(-1);
  }

  function commit(option: string, accept = onChoose) {
    setOpen(adding);
    setQuery(undefined);
    setActive(-1);
    accept(option);
  }

  return <div className="lyssna-suggestion-control" ref={control}>
    <input {...inputProps} ref={input} type="text" role="combobox" aria-label={label} disabled={disabled}
      aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      aria-activedescendant={highlighted === undefined ? undefined : `${id}-${active}`}
      value={value} autoComplete="off" spellCheck={false}
      onFocus={event => {
        event.currentTarget.select();
        if (openOnFocus) setOpen(true);
      }} onClick={() => { if (openOnFocus) setOpen(true); }}
      onBlur={() => { close(); onFinish?.(query); }}
      onChange={event => {
        const next = event.currentTarget.value;
        setQuery(next);
        setActive(-1);
        setOpen(true);
        onChange(next);
      }} onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (onCommitText && (event.key === "," || (event.key === "Enter" && highlighted === undefined))) {
          event.preventDefault();
          commit(value, onCommitText);
        } else if (event.key === "Escape" && (open || query !== undefined)) {
          event.preventDefault();
          event.stopPropagation();
          close();
          onFinish?.();
        } else if (event.key === "Enter" && (open || query !== undefined)) {
          if (highlighted !== undefined) {
            event.preventDefault();
            commit(highlighted);
          } else {
            if (onFinish) event.preventDefault();
            close();
            onFinish?.(query);
          }
        } else if (matches.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          const next = event.key === "ArrowDown" ? (active + 1) % matches.length
            : active <= 0 ? matches.length - 1 : active - 1;
          setOpen(true);
          setActive(next);
        }
      }} />
    {!adding && <button type="button" tabIndex={-1} disabled={disabled}
      aria-label={`${expanded ? "Hide" : "Show"} ${label.toLowerCase()} suggestions`}
      onPointerDown={event => event.preventDefault()} onClick={() => { input.current?.focus(); setOpen(!open); setActive(-1); }}>
      <ChevronDown size={16} aria-hidden="true" />
    </button>}
    <ul className="lyssna-suggestion-options" ref={list} id={id} popover={openOnFocus ? "manual" : "auto"} role="listbox" aria-label={`${label} suggestions`}
      onToggle={event => { if (!openOnFocus && event.newState === "closed" && !list.current?.matches(":popover-open")) setOpen(false); }}>
      {matches.map((option, index) => <li key={option} id={`${id}-${index}`} role="option" aria-selected={option === selected}
        data-active={index === active || undefined} onPointerDown={event => event.preventDefault()} onClick={() => commit(option)}>
        <span>{option}</span>{option === selected && <Check size={14} aria-hidden="true" />}
      </li>)}
    </ul>
    {children}
  </div>;
}
