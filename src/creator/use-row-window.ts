import { useInstance } from "../component-refs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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
  // A count change alone keeps the viewport and all surviving DOM nodes.
  // MutationObserver already handles inserted and removed cards.
  const near = useMemo(() => new Set<number>(), [windowRows, uri, lineList, window]);
  useEffect(() => {
    let changed = false;
    for (const index of near) {
      if (index >= count) {
        near.delete(index);
        changed = true;
      }
    }
    if (changed) setNearRows(new Set(near));
  }, [near, count]);
  const rowHeights = useInstance(Map<number, number>);
  useEffect(() => {
    rowHeights.clear();
  }, [uri, windowRows]);
  useEffect(() => {
    if (!windowRows || !lineList) return;
    let active = true;
    const observer = new window.IntersectionObserver((entries) => {
      if (!active || !lineList.isConnected) return;
      let changed = false;
      for (const { target, boundingClientRect, isIntersecting } of entries) {
        if (target.parentElement !== lineList) continue;
        const row = target as HTMLElement;
        const index = Number(row.dataset.line);
        if (row.classList.contains("ttml-card") && boundingClientRect.height > 0) {
          rowHeights.set(index, boundingClientRect.height);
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
    near.clear();
    setNearRows(previous => previous.size ? new Set() : previous);
    lineList.querySelectorAll(":scope > [data-line]").forEach(row => observer.observe(row));
    changes.observe(lineList, { childList: true });
    return () => { active = false; changes.disconnect(); observer.disconnect(); };
  }, [windowRows, near, lineList, window]);
  return { list, attachLineList, windowRows, nearRows, rowHeights };
}
