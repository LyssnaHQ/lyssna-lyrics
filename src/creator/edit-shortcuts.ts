import type { RefObject } from "react";
import { focusWithoutScroll } from "../focus";
import { cancelImmediateEvent, captureKeys, listen, preventDefault } from "../listen";
import { playbarSelectors } from "../playbar-controls";
import { IS_MAC } from "./environment";
import type { CreatorLine, Cursor } from "./ttml-creator-model";

export const shortcutTargets = {
  fields: "input, textarea, select, [role='combobox'], [contenteditable]:not([contenteditable='false'])",
  dialogs: ".lyrics-settings-backdrop, .ttml-recording-popover, .review-panel, .review-resize-handle",
};
export const shortcutOverlays = `${shortcutTargets.dialogs}, .ttml-spectrum-menu`;

type CreatorWindow = Window & typeof globalThis;

export function editorSelection(tree: Node & { getSelection?(): Selection | null }, window: Window) {
  return tree.getSelection?.() ?? window.getSelection();
}

export function isEditCommand(event: KeyboardEvent) {
  return (IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
    !event.altKey && !event.isComposing;
}

export function shortcutId(event: KeyboardEvent, key: string) {
  return event.code && event.code !== "Unidentified" ? event.code : key;
}

export function attachEmDash(window: CreatorWindow, root: HTMLElement) {
  const { document } = window;
  const insertEmDash = (event: KeyboardEvent) => {
    const minus = event.key === "-" || (IS_MAC && event.key === "\u2013");
    if (!minus || !event.altKey || event.ctrlKey || event.metaKey ||
      event.shiftKey || event.isComposing) return;
    const field = event.composedPath()[0];
    if (!(field instanceof window.HTMLInputElement || field instanceof window.HTMLTextAreaElement) ||
      field.disabled || field.readOnly || !root.contains(field) ||
      !field.closest(".ttml-creator") || !field.matches(":focus")) return;
    const { selectionStart, selectionEnd } = field;
    if (selectionStart === null || selectionEnd === null) return;

    cancelImmediateEvent(event);
    const dash = "\u2014";
    // Native text insertion preserves the field's undo history.
    if (document.execCommand?.("insertText", false, dash)) return;
    field.setRangeText(dash, selectionStart, selectionEnd, "end");
    field.dispatchEvent(new window.InputEvent("input", {
      bubbles: true, composed: true, inputType: "insertText", data: dash,
    }));
  };
  return listen(window, "keydown", insertEmDash, true);
}

interface EditShortcuts {
  linesRef: RefObject<CreatorLine[]>;
  stateRef: RefObject<{ cursor: Cursor }>;
  history: RefObject<{ past: readonly unknown[]; future: readonly unknown[] }>;
  textRedoField: RefObject<HTMLInputElement | undefined>;
  setMenu(value: null): void;
  selectAllLines(): void;
  undo(): void;
  redo(): void;
}

export function attachEditShortcuts(window: CreatorWindow, root: HTMLElement, {
  linesRef, stateRef, history, textRedoField, setMenu, selectAllLines, undo, redo,
}: EditShortcuts) {
  const { document } = window;
  const pressed = new Map<string, "draft" | "text" | "outside">();
  let lastTextHistory: { target: EventTarget; type: string; timestamp: number } | undefined;
  const isTextInput = (target: EventTarget | null): target is HTMLInputElement =>
    target instanceof window.HTMLInputElement && /^(text|search|number|password|email|url|tel)$/.test(target.type);
  const rememberTextUndo = (event: Event) => {
    if (!isTextInput(event.target)) return;
    const type = event instanceof window.InputEvent ? event.inputType : "";
    textRedoField.current = type === "historyUndo" ? event.target : undefined;
    lastTextHistory = type === "historyUndo" || type === "historyRedo"
      ? { target: event.target, type, timestamp: event.timeStamp } : undefined;
  };
  const clearTextUndo = (event: FocusEvent) => {
    if (textRedoField.current === event.target) textRedoField.current = undefined;
  };
  const onEditShortcut = (event: KeyboardEvent) => {
    const release = event.type === "keyup";
    // The release belongs to the original target even after focus or modifiers change.
    if (release && pressed.size) {
      const id = shortcutId(event, event.key.toLowerCase());
      const press = pressed.get(id);
      if (press !== undefined) {
        pressed.delete(id);
        lastTextHistory = undefined;
        if (press === "draft") preventDefault(event);
        if (press !== "outside") event.stopImmediatePropagation();
        return;
      }
    }
    if (!isEditCommand(event)) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y" && (key !== "a" || event.shiftKey)) return;

    const keyId = shortcutId(event, key);
    const path = event.composedPath();
    const target = path[0] ?? null;
    const action = key === "a" ? "select-all" : key === "y" || event.shiftKey ? "redo" : "undo";
    // Native text undo may already have changed the field when only keyup reaches us.
    const textHistoryRan = release && lastTextHistory?.target === target &&
      lastTextHistory.type === (action === "undo" ? "historyUndo" : "historyRedo") &&
      action !== "select-all" && event.timeStamp - lastTextHistory.timestamp < 1_000;
    lastTextHistory = undefined;
    const inEditor = target instanceof window.Element &&
      (path.includes(root) || target === document.body || target === document.documentElement ||
        path.some(node => node instanceof window.Element && node.matches(playbarSelectors.bar))) &&
      !target.closest(shortcutTargets.dialogs) &&
      !root.querySelector(".ttml-dialog, .lyrics-settings-backdrop");
    if (!inEditor) {
      if (!release) pressed.set(keyId, "outside");
      return;
    }
    const field = isTextInput(target) ? target : undefined;
    const native = target instanceof window.HTMLTextAreaElement ||
      (target instanceof window.HTMLElement && target.isContentEditable) ||
      (field && (action === "select-all"
        ? !!field.value || !field.classList.contains("ttml-chip-add")
        : field.value !== field.defaultValue || (action === "redo" && textRedoField.current === field)));
    const text = native || textHistoryRan || (event.repeat && pressed.get(keyId) === "text");
    if (!release) pressed.set(keyId, text ? "text" : "draft");
    event.stopImmediatePropagation();
    if (text) return;
    preventDefault(event);

    // Spotify can dispatch only keyup for a shortcut. The paired keyup above never executes it again.
    if (action === "select-all") {
      if (event.repeat || !linesRef.current.length) return;
      editorSelection(root.getRootNode(), window)?.removeAllRanges();
      setMenu(null);
      selectAllLines();
      focusWithoutScroll(root.querySelector<HTMLElement>(`.ttml-line[data-line="${stateRef.current.cursor.line}"]`));
      return;
    }
    if (!history.current[action === "redo" ? "future" : "past"].length) return;
    field?.blur();
    setMenu(null);
    if (action === "redo") redo();
    else undo();
  };
  const clearPressed = () => {
    pressed.clear();
    lastTextHistory = undefined;
  };
  root.addEventListener("input", rememberTextUndo, true);
  root.addEventListener("focusout", clearTextUndo);
  const removeKeys = captureKeys(window, onEditShortcut, clearPressed);
  return () => {
    root.removeEventListener("input", rememberTextUndo, true);
    root.removeEventListener("focusout", clearTextUndo);
    removeKeys();
  };
}
