import { focusWithoutScroll } from "../focus";
import { collapseWhitespace } from "../whitespace";
import { cancelEvent } from "../listen";

export const lyricsSelector = ".lyssna-lyrics-view, #LyssnaLyricsPage, #SpicyLyricsPage";

// Only reuse this lookup within a read-only batch of mutations. If a target
// has no matching ancestor, any path shared with the next target is clear.
export function createScopeLookup(selector: string) {
  let outside: Element | null = null;
  let nearby = true;
  return (target: Element) => {
    if (outside === target) return null;
    let current: Element = target;
    if (nearby && outside) {
      // Track list rows usually have the same depth. Check for uneven nesting
      // near the end of the walk, then let closest() handle distant branches.
      let other: Element | null = outside;
      for (let depth = 0; depth < 6; depth++) {
        if (current.matches(selector)) return current;
        const parent = current.parentElement;
        other = other?.parentElement ?? null;
        if (!parent || other === parent || (depth >= 4 && parent.contains(outside))) {
          outside = target;
          return null;
        }
        current = parent;
      }
      nearby = false;
    }
    const scope = current.closest(selector);
    if (!scope) outside = target;
    return scope;
  };
}

// Reuse an ignored subtree only within one observer delivery. A render
// may update dozens of descendants of the same lyrics surface.
export function ignoredRoot(target: Node, root: Element | null, selector = lyricsSelector) {
  if (!(target instanceof Element)) return null;
  return root?.contains(target) ? root : target.closest(selector);
}

export function someNode(nodes: NodeList, accept: (node: Node) => boolean) {
  for (let i = 0, count = nodes.length; i < count; i++) {
    if (accept(nodes[i])) return true;
  }
  return false;
}

export const isElement = (node: Node): node is Element => node.nodeType === Node.ELEMENT_NODE;

export function elementsChanged(record: MutationRecord) {
  return someNode(record.addedNodes, isElement) || someNode(record.removedNodes, isElement);
}

export function findMatch(el: Element, selector: string, deep = true) {
  return el.matches(selector) ? el : deep && el.firstElementChild ? el.querySelector(selector) : null;
}

// Check the added and removed nodes in place
// so document observers can stop at the first relevant subtree.
function containsMatch(nodes: NodeList, selector: string, ignoreRoot?: string) {
  for (let i = 0, count = nodes.length; i < count; i++) {
    const node = nodes[i];
    if (!isElement(node) || !findMatch(node, selector)) continue;
    if (!ignoreRoot || !node.matches(ignoreRoot)) return true;
  }
  return false;
}

export function changedTreeMatches(record: MutationRecord, selector: string, ignoreRoot?: string) {
  return record.type === "childList" && (
    containsMatch(record.addedNodes, selector, ignoreRoot) ||
    containsMatch(record.removedNodes, selector, ignoreRoot)
  );
}

export function normalizeText(value: string | null | undefined) {
  return collapseWhitespace(value).toLowerCase();
}

export function isElementVisible(element: HTMLElement) {
  return !!(element.offsetParent || element.getClientRects().length);
}

const encoreMenu = "[data-encore-id='menu'][role='menu']";
const encoreRow = "[data-encore-id='menuRow']";
const rootMenu = `[role='menu'][data-depth='0'], ${encoreMenu}:not([data-depth], [data-trigger='ContextMenuSubmenu'] *)`;

export const menuSelectors = {
  encore: encoreMenu,
  row: encoreRow,
  root: rootMenu,
  section: `${encoreMenu}, [data-encore-id='menuSection']`,
  profile: `#context-menu [role='menu'], ${rootMenu}`,
  action: `${encoreRow}, button, [role='menuitem']`,
  embed: `:is([role='dialog'], [role='menu'][data-depth]:not([data-depth='0'])) :is(button, a, ${encoreRow})`,
} as const;

export function findElement<T extends HTMLElement = HTMLElement>(
  root: ParentNode | undefined, selector: string, accept: (node: T) => boolean,
) {
  if (!root) return;
  const nodes = root.querySelectorAll<T>(selector);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (accept(node)) return node;
  }
}

export function getMenuRowAction(row: HTMLElement) {
  return row.matches(menuSelectors.row) ? row : row.querySelector<HTMLElement>(
    ":scope > :is(.main-contextMenu-menuItemButton, button, a, [role='menuitem'], [role='menuitemcheckbox'])"
  );
}

export function menuActionLabel(action: HTMLElement | null) {
  return normalizeText(action?.querySelector(
    ".main-contextMenu-menuItemLabel, [data-encore-id='text'], [data-encore-id='type'], .TypeElement-type-mesto"
  )?.textContent ?? action?.textContent);
}

export function getEncoreSubmenuTrigger(menu: HTMLElement) {
  const label = menu.getAttribute("aria-labelledby") ??
    menu.closest("[data-trigger='ContextMenuSubmenu']")?.getAttribute("aria-labelledby");
  const trigger = label && menu.ownerDocument.getElementById(label);
  return trigger instanceof HTMLElement && trigger.matches(menuSelectors.row) ? trigger : null;
}

export function getEncoreSubmenu(trigger: HTMLElement) {
  const id = trigger.getAttribute("aria-controls");
  const controlled = id && trigger.ownerDocument.getElementById(id);
  if (controlled instanceof HTMLElement && controlled.matches(menuSelectors.encore)) return controlled;
  return findElement(trigger.ownerDocument, menuSelectors.encore,
    menu => getEncoreSubmenuTrigger(menu) === trigger && isElementVisible(menu));
}

export function openEncoreSubmenu(trigger: HTMLElement, focus = true) {
  if (focus) focusWithoutScroll(trigger);
  const key = getComputedStyle(trigger).direction === "rtl" ? "ArrowLeft" : "ArrowRight";
  trigger.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

// React Aria's collection order does not follow DOM moves or hidden rows.
const encoreNavigation = new WeakSet<HTMLElement>();
export function useVisibleEncoreMenuOrder(menu: HTMLElement, active = () => true) {
  if (!menu.matches(menuSelectors.encore) || encoreNavigation.has(menu)) return;
  encoreNavigation.add(menu);
  menu.addEventListener("keydown", event => {
    if (!active() || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || target.closest("[role='menu']") !== menu ||
        target.matches("input, textarea, [contenteditable='true']")) return;
    const rows = [...menu.querySelectorAll<HTMLElement>("[role^='menuitem']")].filter(row =>
      row.closest("[role='menu']") === menu &&
      !row.matches("[aria-disabled='true'], [data-disabled], :disabled") && isElementVisible(row));
    if (!rows.length) return;
    const index = rows.indexOf(target.closest<HTMLElement>("[role^='menuitem']") ?? target);
    let next = 0;
    if (event.key === "End") next = rows.length - 1;
    else if (event.key === "ArrowDown") next = (index + 1) % rows.length;
    else if (event.key === "ArrowUp") next = (index < 0 ? rows.length - 1 : index - 1 + rows.length) % rows.length;
    cancelEvent(event);
    rows[next].focus();
  }, true);
}

export function toggleElementDisplay(element: HTMLElement, hidden: boolean) {
  if (hidden) {
    if (!("spotifyPlusOriginalDisplay" in element.dataset)) {
      element.dataset.spotifyPlusOriginalDisplay = element.style.display || "";
      element.dataset.spotifyPlusOriginalDisplayPriority = element.style.getPropertyPriority("display");
    }
    if (element.style.display !== "none") element.style.display = "none";
    return;
  }

  if ("spotifyPlusOriginalDisplay" in element.dataset) {
    // Leave subsequent changes made by Spotify or other extensions alone.
    if (element.style.display === "none" && !element.style.getPropertyPriority("display")) {
      const original = element.dataset.spotifyPlusOriginalDisplay ?? "";
      if (original) {
        element.style.setProperty("display", original, element.dataset.spotifyPlusOriginalDisplayPriority ?? "");
      } else {
        element.style.removeProperty("display");
      }
    }
    delete element.dataset.spotifyPlusOriginalDisplay;
    delete element.dataset.spotifyPlusOriginalDisplayPriority;
  }
}
