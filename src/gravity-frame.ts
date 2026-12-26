type WordView = {
  size?: { width: number; height: number };
  transform?: string;
};

export function trackGravityStage(stage: HTMLElement) {
  const words = new Map<HTMLElement, WordView>();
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
    add(node: HTMLElement) {
      wordsChanged = true;
      words.set(node, {});
      observer.observe(node, { box: "border-box" });
    },
    remove(node: HTMLElement) {
      wordsChanged = true;
      words.delete(node);
      observer.unobserve(node);
    },
    size(node: HTMLElement) { return words.get(node)?.size; },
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
    move(node: HTMLElement, transform: string) {
      const word = words.get(node);
      if (!word || word.transform === transform) return;
      word.transform = transform;
      node.style.transform = transform;
    },
    dispose() {
      observer.disconnect();
      words.clear();
    },
  };
}
