import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import shortcodes from "../../vendor/emojibase-data-18.0.0/shortcodes.txt?raw&shortcodes";
import { useAnchoredPopover } from "../anchored-popover";

type Field = HTMLInputElement | HTMLTextAreaElement;
type Match = { start: number; end: number; names: string[]; active: number };

// Only expand the requested prefix. The shared table has already resolved
// duplicates and preserved the original English iamcal and local aliases.
const groups = new Map<string, Map<string, string>>();
const empty = new Map<string, string>();
function emojiNames(key: string) {
  const prefix = key.slice(0, 2);
  const packed = shortcodes[prefix];
  if (!packed) return empty;
  let names = groups.get(prefix);
  if (!names) {
    const words = packed.split(" ");
    names = new Map();
    for (let i = 0; i < words.length; i += 2) names.set(prefix + words[i], words[i + 1]);
    groups.set(prefix, names);
  }
  return names;
}

export function useEmojiShortcodes(change: (value: string) => void, send?: () => void) {
  const id = useId();
  const field = useRef<Field | null>(null);
  const panel = useRef<HTMLUListElement>(null);
  const [match, setMatch] = useState<Match>();
  useAnchoredPopover(window, !!match, field, panel, { matchWidth: true, joined: true });
  useLayoutEffect(() => {
    if (match) panel.current?.children[match.active]?.scrollIntoView({ block: "nearest" });
  }, [match]);

  function insert(name: string, start: number, end: number) {
    const input = field.current;
    const glyph = emojiNames(name).get(name);
    if (!input || !glyph) return;
    setMatch(undefined);
    if (input.maxLength >= 0 && input.value.length - (end - start) + glyph.length > input.maxLength) {
      change(input.value);
      return;
    }
    input.setRangeText(glyph, start, end, "end");
    change(input.value);
  }

  function onChange(event: ChangeEvent<Field>) {
    const input = event.currentTarget;
    field.current = input;
    const end = input.selectionEnd ?? 0;
    const token = !(event.nativeEvent as InputEvent).isComposing &&
      /(?<![\p{L}\p{N}_]):([a-z0-9_+-]{1,80})(:?)$/iu.exec(input.value.slice(Math.max(0, end - 84), end));
    if (token) {
      const key = token[1].toLowerCase();
      const start = end - token[0].length;
      if (token[2] && emojiNames(key).has(key)) return insert(key, start, end);
      if (!token[2] && key.length >= 2 && !/^\d+$/.test(key)) {
        const names = emojiNames(key);
        const choices = names.has(key) ? [key] : [];
        for (const name of names.keys()) {
          if (name !== key && name.startsWith(key)) choices.push(name);
          if (choices.length >= 5) break;
        }
        if (choices.length) {
          setMatch({ start, end, names: choices, active: 0 });
          change(input.value);
          return;
        }
      }
    }
    setMatch(undefined);
    change(input.value);
  }

  function onKeyDown(event: KeyboardEvent<Field>) {
    if (event.nativeEvent.isComposing) return;
    if (match && ["ArrowUp", "ArrowDown", "Escape", "Enter", "Tab"].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const { active, names, start, end } = match;
      if (event.key === "Escape") setMatch(undefined);
      else if (event.key === "Enter" || event.key === "Tab") insert(names[active], start, end);
      else setMatch({ ...match, active: (active + (event.key === "ArrowUp" ? -1 : 1) + names.length) % names.length });
    } else if (event.key === "Enter" && send) {
      event.preventDefault();
      send();
    }
  }

  return {
    props: {
      onChange, onKeyDown, onBlur: () => setMatch(undefined),
      onSelect: () => {
        if (match && (field.current?.selectionStart !== match.end || field.current.selectionEnd !== match.end))
          setMatch(undefined);
      },
      "aria-autocomplete": "list" as const,
      "aria-controls": match ? id : undefined,
      "aria-activedescendant": match ? `${id}-${match.active}` : undefined,
    },
    menu: match && <ul ref={panel} id={id} className="review-emoji" role="listbox" aria-label="Emoji" popover="manual">
      {match.names.map((name, index) => <li key={name} id={`${id}-${index}`} role="option"
        aria-selected={index === match.active} onPointerDown={event => event.preventDefault()}
        onClick={() => insert(name, match.start, match.end)}>
        <span>{emojiNames(name).get(name)}</span>:{name}:
      </li>)}
    </ul>,
  };
}
