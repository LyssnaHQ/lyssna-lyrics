import { focusFirstButton, focusWithoutScroll } from "../focus";
import { cancelEvent, stopPropagation } from "../listen";
import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { ClipboardPaste, Copy, Scissors, SpellCheck } from "lucide-react";
import { buildSpelling } from "./spelling";
import { assetLoader } from "../optional-assets";
import type { Host } from "../host";
import { useEmojiShortcodes } from "./emoji-shortcodes";

type Field = HTMLInputElement | HTMLTextAreaElement;
type Correction = {
  field: Field;
  value: string;
  start: number;
  end: number;
  choices: string[];
  x: number;
  y: number;
};

let english: Awaited<ReturnType<typeof buildSpelling>> | undefined;
let loading = false;

async function prepareSpelling() {
  if (english || loading) return;
  loading = true;
  try {
    // Let the raw downloads go once the expanded dictionary is ready.
    // Lyssna currently serves lyric guides only. Keep review text on-device.
    const affixes = assetLoader("dictionary-en@4.0.0/index.aff",
      "sha256-iuHxnUhA2VdyitkFVdWo3/bMXARieclf8MAPwKATbHs=", "npm");
    const dictionary = assetLoader("dictionary-en@4.0.0/index.dic",
      "sha256-8LGiNL0Xi90Bh1sqOSqWR/iIuP6Hn3nFKq5iwnWbNkc=", "npm");
    const [aff, dic] = await Promise.all([affixes(), dictionary()]);
    const decoder = new TextDecoder();
    english = await buildSpelling(decoder.decode(aff), decoder.decode(dic));
  } catch { /* Leave the native menu available and retry on next focus. */ }
  finally { loading = false; }
}

function correctionAt(field: Field) {
  const { selectionStart, selectionEnd, value, maxLength } = field;
  if (selectionStart === null || selectionEnd === null) return;
  // Chromium can select the marked word or place the caret inside it.
  // Leave partial selections and multi-word edits to the native menu.
  for (const match of value.matchAll(/[\p{L}\p{M}\p{N}_]+(?:['’][\p{L}\p{M}\p{N}_]+)*/gu)) {
    const word = match[0];
    const start = match.index;
    const end = start + word.length;
    if (selectionStart < start || selectionStart > end) continue;
    if (selectionStart !== selectionEnd && (selectionStart !== start || selectionEnd !== end)) return;
    if (word.length < 2 || word.length > 40 || !/^[a-z'’]+$/i.test(word)) return;
    if (!english) return;
    const choices = english.suggest(word)
      .filter(text => maxLength < 0 || value.length - word.length + text.length <= maxLength)
      .slice(0, 5);
    if (choices.length) return { field, value, start, end, choices };
    return;
  }
}

export function useReviewField(host: Host, change: (value: string) => void, send?: () => void) {
  const emoji = useEmojiShortcodes(change, send);
  const [target, setTarget] = useState<Correction>();
  const menu = useRef<HTMLDivElement>(null);

  function onContextMenu(event: MouseEvent<Field>) {
    const field = event.currentTarget;
    if (event.shiftKey || field.readOnly || field.disabled) return;
    const match = correctionAt(field);
    if (!match) return;
    cancelEvent(event);
    field.setSelectionRange(match.start, match.end);
    const rect = field.getBoundingClientRect();
    const keyboard = !event.clientX && !event.clientY;
    setTarget({ ...match, x: keyboard ? rect.left : event.clientX, y: keyboard ? rect.bottom : event.clientY });
  }

  useLayoutEffect(() => {
    const element = menu.current;
    if (!target || !element) return;
    if (!element.matches(":popover-open")) element.showPopover({ source: target.field });
    element.style.left = Math.max(8, Math.min(target.x, window.innerWidth - element.offsetWidth - 8)) + "px";
    element.style.top = Math.max(8, Math.min(target.y, window.innerHeight - element.offsetHeight - 8)) + "px";
    focusFirstButton(element);
  }, [target]);

  async function choose(action: "replace" | "cut" | "copy" | "paste", text = "") {
    if (!target) return;
    const { field, value, start, end } = target;
    menu.current?.hidePopover();
    const editable = () => field.isConnected && !field.readOnly && !field.disabled && field.value === value;
    if (!editable()) return;
    focusWithoutScroll(field);
    field.setSelectionRange(start, end);
    try {
      if (action === "cut" || action === "copy") {
        await host.copyText(value.slice(start, end));
        if (action === "copy") return;
      } else if (action === "paste") {
        if (document.execCommand("paste")) return;
        text = await navigator.clipboard.readText();
        if (!text) return;
      }
    } catch {
      host.notifyError("Couldn't access the clipboard. Hold Shift and right-click for Spotify's menu.");
      return;
    }
    if (!editable() || !field.matches(":focus") || field.selectionStart !== start || field.selectionEnd !== end) return;
    // Use a native edit so Undo and the draft's normal input handler both run.
    if (!document.execCommand(action === "cut" ? "delete" : "insertText", false, text)) {
      if (field.maxLength >= 0) text = text.slice(0, field.maxLength - value.length + end - start);
      field.setRangeText(text, start, end, "end");
      change(field.value);
    }
  }

  return {
    props: { ...emoji.props, onFocus: prepareSpelling, onContextMenu },
    menu: <>
      {emoji.menu}
      {target && <div ref={menu} className="review-options review-spelling" popover="auto" role="group"
        aria-label="English spelling suggestions" onToggle={event => {
          if (event.newState === "closed" && !event.currentTarget.matches(":popover-open")) setTarget(undefined);
        }}
        onKeyDown={event => {
          if (event.key === "Escape") {
            stopPropagation(event);
            event.currentTarget.hidePopover();
            return;
          }
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          cancelEvent(event);
          const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
          const index = buttons.findIndex(button => button === event.target);
          buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length].focus();
        }}>
        {target.choices.map(text => <button key={text} type="button" onClick={() => void choose("replace", text)}>
          <SpellCheck size={15} aria-hidden="true" />{text}
        </button>)}
        <hr />
        <button type="button" onClick={() => void choose("cut")}><Scissors size={15} aria-hidden="true" />Cut</button>
        <button type="button" onClick={() => void choose("copy")}><Copy size={15} aria-hidden="true" />Copy</button>
        <button type="button" onClick={() => void choose("paste")}><ClipboardPaste size={15} aria-hidden="true" />Paste</button>
      </div>}
    </>,
  };
}
