import type { Body } from "./lyssna/gravity-body";

export type GravityBody = Body & { spawned: boolean; entryFrame?: number; previousAngle?: number };

type WordView = {
  node: HTMLElement;
  body?: GravityBody;
  size?: { width: number; height: number };
  x?: number;
  y?: number;
  angle?: number;
  scale?: number;
};

export function trackGravityStage(stage: HTMLElement) {
  const words = new Map<HTMLElement, WordView>();
  const mounted: WordView[] = [];
  let resized = false, wordsChanged = true;
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === stage) {
        resized = true;
        continue;
      }
      const word = words.get(entry.target as HTMLElement);
      const size = entry.borderBoxSize[0];
      if (word && size) {
        word.size = { width: size.inlineSize, height: size.blockSize };
        wordsChanged = true;
      }
    }
  });
  observer.observe(stage, { box: "border-box" });

  return {
    mounted,
    add(node: HTMLElement) {
      wordsChanged = true;
      words.set(node, { node });
      observer.observe(node, { box: "border-box" });
    },
    remove(node: HTMLElement) {
      wordsChanged = true;
      mounted.length = 0;
      words.delete(node);
      observer.unobserve(node);
    },
    word(node: HTMLElement) { return words.get(node)!; },
    takeWordChanges() {
      const changed = wordsChanged;
      wordsChanged = false;
      return changed;
    },
    takeStageResize() {
      const changed = resized;
      resized = false;
      return changed;
    },
    paint() {
      for (const word of mounted) {
        const body = word.body;
        if (!body?.spawned) continue;
        const x = body.x - body.width / 2, y = body.y - body.height / 2;
        if (word.x === x && word.y === y && word.angle === body.angle && word.scale === body.scale) continue;
        word.x = x;
        word.y = y;
        word.angle = body.angle;
        word.scale = body.scale;
        word.node.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${body.angle}deg) scale(${body.scale})`;
      }
    },
    dispose() {
      mounted.length = 0;
      observer.disconnect();
      words.clear();
    },
  };
}
