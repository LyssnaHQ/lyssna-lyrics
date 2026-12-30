import { useEffect, useMemo, useRef, useState } from "react";
import { gravityAnchor, visibleGravity, type Entity, type prepareGravity } from "./gravity-timeline";
import { GRAVITY } from "./space-gravity";

type Prepared = ReturnType<typeof prepareGravity>;

/** Keep the scene's word set stable between changes, including during
 * fades and separate timing updates from annotations. */
export function useGravityWords(
  prepared: Prepared,
  boundary: number,
  count: number,
  currentLineOnly: boolean,
  waitKey: string,
) {
  const previous = useRef<{ prepared: Prepared; visible: Entity[]; shownKeys: Set<string> }>(undefined);
  const anchor = useMemo(() => gravityAnchor(prepared, boundary), [prepared, boundary]);
  const anchorLine = anchor.line;
  const visible = useMemo(() => {
    const next = visibleGravity(prepared, boundary, count, currentLineOnly, anchor);
    const before = previous.current;
    if (before?.prepared === prepared && before.visible.length === next.length &&
        next.every((entity, i) => entity === before.visible[i])) return before.visible;
    return next;
  }, [prepared, boundary, count, currentLineOnly, anchor]);
  const shownKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const entity of visible) keys.add(entity.key);
    if (waitKey) keys.add(waitKey);
    return keys;
  }, [visible, waitKey]);
  // Each departing batch keeps its own fade, even when more words leave.
  const [leaving] = useState(() => new Map<Entity, number>());
  const [expired, setExpired] = useState(0);
  const [fadeTimers] = useState(() => new Set<number>());
  useEffect(() => {
    return () => {
      for (const timer of fadeTimers) window.clearTimeout(timer);
      fadeTimers.clear();
      leaving.clear();
    };
  }, [prepared, fadeTimers, leaving]);
  useEffect(() => {
    const before = previous.current;
    previous.current = { prepared, visible, shownKeys };
    if (before?.prepared !== prepared || before.visible === visible) return;
    const gone = before.visible.filter(entity => !shownKeys.has(entity.key));
    if (!gone.length) return;
    const timer = window.setTimeout(() => {
      fadeTimers.delete(timer);
      // A word can return and start a new fade before this one finishes.
      let changed = false;
      for (const entity of gone) {
        if (leaving.get(entity) !== timer) continue;
        leaving.delete(entity);
        if (!previous.current?.shownKeys.has(entity.key)) changed = true;
      }
      if (changed) setExpired(count => count + 1);
    }, GRAVITY.presenceFadeMs + 40);
    fadeTimers.add(timer);
    // The committing render already included the departing words.
    // Only expiration needs to schedule another render.
    for (const entity of gone) leaving.set(entity, timer);
  }, [prepared, visible, shownKeys, leaving, fadeTimers]);
  // Keep departing nodes mounted until the fade timer takes ownership.
  const shownLines = useMemo(() => {
    const groups = new Map<number, Entity[]>();
    const add = (entity: Entity) => {
      const group = groups.get(entity.line);
      if (group) group.push(entity);
      else groups.set(entity.line, [entity]);
    };
    for (const entity of visible) add(entity);
    if (previous.current?.prepared === prepared) {
      for (const entity of leaving.keys()) if (!shownKeys.has(entity.key)) add(entity);
      if (visible !== previous.current.visible) {
        for (const entity of previous.current.visible)
          if (!shownKeys.has(entity.key) && !leaving.has(entity)) add(entity);
      }
    }
    return [...groups];
  }, [visible, prepared, leaving, shownKeys, expired]);

  return { anchorLine, shownKeys, shownLines };
}
