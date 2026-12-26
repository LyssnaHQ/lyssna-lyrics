import { useCallback, useEffect, useRef, type RefObject } from "react";
import { focusWithoutScroll } from "../focus";

const GLIDE_MS = 550;

export function useRowScroll(list: RefObject<HTMLDivElement | null>, editorScale: number, reduceMotion: boolean) {
  const glide = useRef(0);
  const cancelGlide = useCallback(() => cancelAnimationFrame(glide.current), []);
  const centre = useCallback(
    (index: number, showWord = false, timingFrom?: number) => {
      const container = list.current;
      if (!container) return;
      const selector = `[data-line="${index}"]`;
      const word = showWord && container.querySelector<HTMLElement>(`.ttml-line${selector} .ttml-unit[aria-current='true']`);
      if (timingFrom !== undefined) {
        if (word) {
          const active = (container.getRootNode() as Document | ShadowRoot).activeElement;
          if (active !== word && active?.matches(".ttml-unit") && container.contains(active)) focusWithoutScroll(word);
        } else if (timingFrom === index) return;
      }
      const target = word || container.querySelector<HTMLElement>(selector);
      if (!target) return;
      const box = container.getBoundingClientRect();
      const row = target.getBoundingClientRect();
      // A tap within the same line only scrolls when the word leaves the viewport.
      if (timingFrom === index && row.top >= box.top && row.bottom <= box.bottom) return;

      cancelGlide();
      const from = container.scrollTop;
      const to = Math.max(
        0,
        Math.min(
          container.scrollHeight - container.clientHeight,
          from + (row.top - box.top - (box.height - row.height) / 2) / editorScale,
        ),
      );
      if (showWord || reduceMotion || Math.abs(to - from) < 1) {
        container.scrollTop = to;
        return;
      }
      const start = performance.now();
      const step = (time: number) => {
        const t = Math.min(1, (time - start) / GLIDE_MS);
        const eased = 1 - Math.pow(1 - t, 3);
        container.scrollTop = from + (to - from) * eased;
        if (t < 1) glide.current = requestAnimationFrame(step);
      };
      glide.current = requestAnimationFrame(step);
    },
    [list, reduceMotion, editorScale, cancelGlide],
  );
  useEffect(() => cancelGlide, [cancelGlide]);
  return { centre, cancelGlide };
}
