import type { RefObject } from "react";
import type { Host } from "../host";
import { captureKeys } from "../listen";
import { selectedLineIndexes } from "./creator-selection";
import { textOf } from "./creator-text";
import { parseText } from "./draft-timings";
import { IS_MAC } from "./environment";
import type { CreatorLine, Cursor } from "./ttml-creator-model";

export const shortcutTargets = {
  fields: "input, textarea, select, [role='combobox'], [contenteditable]:not([contenteditable='false'])",
  dialogs: ".lyrics-settings-backdrop, .ttml-recording-popover, .review-panel, .review-resize-handle",
};
export const shortcutOverlays = `${shortcutTargets.dialogs}, .ttml-spectrum-menu`;
const blocked = `${shortcutTargets.fields}, ${shortcutOverlays}`;

interface LineClipboard {
  window: Window & typeof globalThis;
  root: HTMLElement;
  host: Host;
  notify(message: string): void;
  insertCopiedLines(after: number, copies: CreatorLine[]): void;
  copiedLines: RefObject<{ text: string; lines: CreatorLine[] } | undefined>;
  linesRef: RefObject<CreatorLine[]>;
  pickedFrom: RefObject<number>;
  pickedRef: RefObject<ReadonlySet<number>>;
  stateRef: RefObject<{ cursor: Cursor }>;
}

export function attachLineClipboard({
  window, root, host, notify, insertCopiedLines, copiedLines, linesRef, pickedFrom, pickedRef, stateRef,
}: LineClipboard) {
  let copiedOnPress = false;
  let pasteShortcut: "pressed" | "pasted" | "fallback" | undefined;
  const resetClipboardKeys = () => {
    copiedOnPress = false;
    pasteShortcut = undefined;
  };
  const isClipboardShortcut = (event: KeyboardEvent) =>
    (IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
    !event.shiftKey && !event.altKey && !event.isComposing;
  const canUseLineClipboard = (event: Event) => {
    const target = event.composedPath()[0];
    return target instanceof window.Element && root.contains(target) &&
      !target.closest(blocked) &&
      !root.querySelector(".ttml-menu, .ttml-dialog");
  };
  const pasteDestination = () => {
    const lastPicked = pickedFrom.current;
    const index = pickedRef.current.has(lastPicked) ? lastPicked : stateRef.current.cursor.line;
    return linesRef.current[index] ? index : undefined;
  };
  const onCopyKey = (event: KeyboardEvent) => {
    const released = event.type === "keyup";
    if (released && copiedOnPress) {
      copiedOnPress = false;
      return;
    }
    if (!isClipboardShortcut(event) || event.repeat) return;
    if (!canUseLineClipboard(event)) return;
    const tree = root.getRootNode() as Node & { getSelection?(): Selection | null };
    const selection = tree.getSelection?.() ?? window.getSelection();
    if (selection?.toString()) return;

    const { cursor } = stateRef.current;
    const lines = linesRef.current;
    const selected = selectedLineIndexes(lines, pickedRef.current, cursor.line).map(index => lines[index]);
    const text = selected.map(textOf).join("\n");
    if (!text) return;
    // Spotify's desktop client may consume the press and deliver only the release.
    copiedOnPress = !released;
    event.preventDefault();
    event.stopImmediatePropagation();
    copiedLines.current = { text, lines: selected };
    void host.copyText(text, window).then(
      () => notify("Lyrics copied."),
      () => notify("Lyrics copied within Creator."),
    );
  };
  const onPasteKey = (event: KeyboardEvent) => {
    if (event.type === "keydown") {
      if (event.repeat || !isClipboardShortcut(event) || !canUseLineClipboard(event)) return;
      pasteShortcut = "pressed";
      // Leave the browser's native paste available while blocking Spotify's shortcut handlers.
      event.stopImmediatePropagation();
      return;
    }
    const press = pasteShortcut;
    pasteShortcut = undefined;
    if (press === "pasted") {
      event.stopImmediatePropagation();
      return;
    }
    if (press !== "pressed" && !isClipboardShortcut(event)) return;
    if (!canUseLineClipboard(event)) return;
    const after = pasteDestination();
    const copied = copiedLines.current;
    if (after === undefined || !copied) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    pasteShortcut = "fallback";
    insertCopiedLines(after, copied.lines);
  };
  const onPaste = (event: ClipboardEvent) => {
    if (!canUseLineClipboard(event)) return;
    if (pasteShortcut === "fallback") {
      pasteShortcut = undefined;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const text = event.clipboardData?.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!text) return;
    const copied = copiedLines.current;
    const copies = copied?.text === text ? copied.lines : parseText(text, { bareSections: true });
    const after = pasteDestination();
    if (after === undefined || !copies.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    pasteShortcut = "pasted";
    insertCopiedLines(after, copies);
  };
  const resetPasteAfterClick = () => { if (pasteShortcut === "fallback" || pasteShortcut === "pasted") pasteShortcut = undefined; };
  const onKey = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (key === "c") onCopyKey(event);
    else if (key === "v") onPasteKey(event);
  };
  const removeKeys = captureKeys(window, onKey, resetClipboardKeys);
  window.addEventListener("paste", onPaste, true);
  window.addEventListener("pointerdown", resetPasteAfterClick, true);
  return () => {
    removeKeys();
    window.removeEventListener("paste", onPaste, true);
    window.removeEventListener("pointerdown", resetPasteAfterClick, true);
  };
}
