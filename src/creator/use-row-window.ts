import { useCallback, useEffect, useRef, useState } from "react";

const WINDOWED_DRAFT_LINES = 24;
export const ESTIMATED_ROW_HEIGHT = 72;

/** Observe rows in the editor's own window, including detached editors. */
export function useRowWindow(window: Window & typeof globalThis, editable: boolean, uri: string | undefined, count: number) {
  const list = useRef<HTMLDivElement>(null);
  const [lineList, setLineList] = useState<HTMLDivElement | null>(null);
  const attachLineList = useCallback((element: HTMLDivElement | null) => {
    list.current = element;
    setLineList(element);
  }, []);
  const windowRows = editable && count >= WINDOWED_DRAFT_LINES && typeof window.IntersectionObserver !== "undefined";
  const [nearRows, setNearRows] = useState<ReadonlySet<number>>(() => new Set());
  const rowHeights = useRef(new Map<number, number>());
  useEffect(() => {
    rowHeights.current.clear();
  }, [uri, windowRows]);
  useEffect(() => {
    if (!windowRows || !lineList) return;
    const near = new Set<number>();
    const observer = new window.IntersectionObserver((entries) => {
      if (!lineList.isConnected) return;
      let changed = false;
      for (const { target, boundingClientRect, isIntersecting } of entries) {
        if (target.parentElement !== lineList) continue;
        const row = target as HTMLElement;
        const index = Number(row.dataset.line);
        if (row.classList.contains("ttml-card") && boundingClientRect.height > 0) {
          rowHeights.current.set(index, boundingClientRect.height);
        }
        if (isIntersecting === near.has(index)) continue;
        changed = true;
        if (isIntersecting) near.add(index);
        else near.delete(index);
      }
      if (changed) setNearRows(new Set(near));
    }, { root: lineList, rootMargin: "240px 0px" });
    // Cards and placeholders swap DOM nodes as they enter and leave the viewport.
    const changes = new window.MutationObserver(records => {
      for (const { addedNodes, removedNodes } of records) {
        for (const node of removedNodes) if (node instanceof window.Element) observer.unobserve(node);
        for (const node of addedNodes) {
          if (node instanceof window.Element && node.hasAttribute("data-line")) observer.observe(node);
        }
      }
    });
    setNearRows(previous => previous.size ? new Set() : previous);
    lineList.querySelectorAll(":scope > [data-line]").forEach(row => observer.observe(row));
    changes.observe(lineList, { childList: true });
    return () => { changes.disconnect(); observer.disconnect(); };
  }, [windowRows, count, uri, lineList, window]);
  return { list, attachLineList, windowRows, nearRows, rowHeights };
}
