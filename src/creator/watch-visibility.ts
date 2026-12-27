type Listener = (entry: IntersectionObserverEntry) => void;

type Group = {
  listeners: WeakMap<Element, Listener | undefined>;
  observer: IntersectionObserver;
  size: number;
};

const groups = new Map<Element | null, Group>();

function groupFor(root: Element | null, target: Element): Group {
  // Unobserving does not discard queued entries. Give reused rows a new
  // observer so a previous submission cannot trigger the next lookup.
  const current = groups.get(root);
  if (current && !current.listeners.has(target)) return current;

  const listeners = new WeakMap<Element, Listener | undefined>();
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) listeners.get(entry.target)?.(entry);
  }, { root });
  const group = { listeners, observer, size: 0 };
  groups.set(root, group);
  return group;
}

export function watchVisibility(target: Element, listener: Listener, root: Element | null = null) {
  const group = groupFor(root, target);
  group.listeners.set(target, listener);
  group.size++;
  group.observer.observe(target);
  return () => {
    if (!group.listeners.get(target)) return;
    group.listeners.set(target, undefined);
    group.observer.unobserve(target);
    group.size--;
    if (!group.size && groups.get(root) === group) groups.delete(root);
  };
}
