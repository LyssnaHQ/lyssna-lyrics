import { isStringArray } from "../value-types";
import { cancelImmediateEvent } from "../listen";
import { readLocal, writeLocalJson } from "../local-storage";
const orderKey = "lyssna:playlist-column-order";

function savedOrder(): string[] {
  try {
    const value = JSON.parse(readLocal(orderKey) || "[]");
    if (isStringArray(value)) return value;
  } catch { /* Ignore invalid preferences. */ }
  return [];
}

// Keep Spotify's DOM order intact. Virtualized rows can append cells in a
// different order, so place them by the same aria-colindex as their heading.
export function playlistColumnOrder(grid: HTMLElement, header: HTMLElement) {
  const rules = document.createElement("style");
  document.head.append(rules);
  const abort = new AbortController();
  const { signal } = abort;
  let preference = savedOrder();
  let columns: { cell: HTMLElement; key: string; track: string; index: number }[] = [];
  let cancel = () => {};
  function layout() {
    const cells = [...header.querySelectorAll<HTMLElement>(":scope > [role=columnheader]")];
    const tracks = getComputedStyle(grid).getPropertyValue("--grid-template-columns").trim().split(/\s+(?=\[)/);
    tracks.push("[recorded] var(--lyssna-recorded-width, 112px)");
    const entries = cells.map(cell => {
      const index = Number(cell.getAttribute("aria-colindex"));
      const track = tracks[index - 1];
      const key = cell.classList.contains("lyssna-recorded-header") ? "@recorded" :
        cell.textContent?.trim() || cell.querySelector("[aria-label]")?.getAttribute("aria-label") || "";
      return { cell, index, track, key };
    });
    const fixed = entries.filter(e => e.cell.classList.contains("main-trackList-rowSectionIndex"));
    const movable = entries.filter(e => !fixed.includes(e));
    if (tracks.length !== cells.length || entries.some(e => !e.track?.startsWith("[")) ||
        movable.some(e => !e.key) || new Set(movable.map(e => e.key)).size !== movable.length) {
      cancel();
      columns = [];
      rules.textContent = "";
      return;
    }
    const rank = (key: string) => preference.includes(key) ? preference.indexOf(key) : preference.length;
    movable.sort((a, b) => rank(a.key) - rank(b.key));
    if (columns.length !== movable.length || movable.some((entry, i) => entry.cell !== columns[i].cell)) cancel();
    columns = movable;
    const ordered = [...fixed, ...columns];
    const row = "[data-lyssna-column-order] .main-trackList-trackListRowGrid:has(> :is(.lyssna-recorded-header,.lyssna-recorded-ring))";
    const css = ordered.every((e, i) => e.index === i + 1) ? "" :
      row + " {grid-template-columns:" + ordered.map(e => e.track).join(" ") + " !important;}" +
      ordered.map((e, i) => row + ' > [aria-colindex="' + e.index + '"] {grid-row:1 !important;grid-column:' + (i + 1) + ' !important;}').join("");
    if (rules.textContent !== css) rules.textContent = css;
  }
  grid.setAttribute("data-lyssna-column-order", "");
  const observer = new MutationObserver(layout);
  observer.observe(grid, { attributes: true, attributeFilter: ["style"] });
  observer.observe(header, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-colindex"] });
  layout();

  let suppress = false;
  header.addEventListener("click", event => {
    if (!suppress) return;
    cancelImmediateEvent(event);
  }, { capture: true, signal });
  header.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || !(event.target instanceof Element) ||
        event.target.closest('[role="separator"]')) return;
    const from = columns.findIndex(e => e.cell.contains(event.target as Node));
    if (from < 0) return;
    cancel();
    const source = columns[from].cell;
    const drag = new AbortController();
    const options = { signal: drag.signal, capture: true };
    let to = from;
    let active = false;
    const clear = () => {
      columns.forEach(e => e.cell.removeAttribute("data-lyssna-drop"));
    };
    cancel = () => {
      drag.abort();
      clear();
      source.removeAttribute("data-lyssna-dragging");
      if (header.hasPointerCapture(event.pointerId)) header.releasePointerCapture(event.pointerId);
      if (active) setTimeout(() => { suppress = false; }, 0);
      cancel = () => {};
    };
    window.addEventListener("pointermove", move => {
      if (move.pointerId !== event.pointerId) return;
      if (!active) {
        if (Math.abs(move.clientX - event.clientX) < 6) return;
        active = suppress = true;
        header.setPointerCapture(event.pointerId);
        source.setAttribute("data-lyssna-dragging", "");
      }
      const target = columns.findIndex(({ cell }) => {
        const rect = cell.getBoundingClientRect();
        return move.clientX >= rect.left && move.clientX <= rect.right;
      });
      if (target < 0 || target === to) return;
      clear();
      to = target;
      if (to !== from) columns[to].cell.dataset.lyssnaDrop = to < from ? "before" : "after";
    }, options);
    window.addEventListener("pointerup", up => {
      if (up.pointerId !== event.pointerId) return;
      cancel();
      if (!active || from === to || !header.contains(document.elementFromPoint(up.clientX, up.clientY))) return;
      const keys = columns.map(e => e.key);
      keys.splice(to, 0, keys.splice(from, 1)[0]);
      const remaining = [...keys];
      preference = preference.map(key => keys.includes(key) ? remaining.shift()! : key);
      preference.push(...remaining);
      writeLocalJson(orderKey, preference);
      layout();
    }, options);
    window.addEventListener("pointercancel", cancel, options);
    window.addEventListener("blur", cancel, options);
    window.addEventListener("keydown", key => { if (key.key === "Escape") cancel(); }, options);
  }, { signal });
  return () => {
    cancel();
    abort.abort();
    observer.disconnect();
    rules.remove();
    grid.removeAttribute("data-lyssna-column-order");
  };
}
