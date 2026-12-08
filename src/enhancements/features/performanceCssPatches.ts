// Adapted from 10k-Reaper's Performance Adviser. See THIRD_PARTY_NOTICES.md.
import type { Host } from "../../host";

const peekSelector = ".track-peek";
const controlsSelector = '[data-testid="player-controls"]';
const peekWrap = "lyssna-perf-peek-wrap";
const peekAnchor = "lyssna-perf-peek-anchor";
const peekRules = new Map([
  [":has(> .track-peek)", `.${peekWrap}`],
  [':has(> [data-testid="player-controls"] .track-peek)', `.${peekAnchor}.${peekAnchor}`],
]);
const volatileState = /:(hover|focus|focus-visible|focus-within|active|target|visited)\b/i;

type Patch = {
  rule: CSSStyleRule;
  original: string;
  replacement: string;
  target?: string;
  witness?: Element | null;
};

function dormantTarget(selector: string) {
  // A single static, positive :has() condition can be parked when its target
  // is absent everywhere. Leave selector lists, negation and UI states alone.
  if (volatileState.test(selector)) return;
  const condition = /^[^(),'"[\]\\]*:has\(([^(),]+)\)[^(),'"[\]\\]*$/.exec(selector)?.[1];
  const target = condition?.trim().replace(/^[>+~]\s*/, "");
  if (target && /^(?:[.#][\w-]+|\[(?!style\b)[\w-]+(?:[~|^$*]?=(?:"[^"]*"|'[^']*'|[\w-]+))?\])+$/i.test(target))
    return target;
}

function walkRules(list: CSSRuleList, visit: (rule: CSSStyleRule) => void) {
  for (const rule of list) {
    if (rule instanceof CSSStyleRule) visit(rule);
    if ("cssRules" in rule) walkRules((rule as CSSGroupingRule).cssRules, visit);
  }
}

function restore({ rule, replacement, original }: Patch) {
  if (rule.selectorText === replacement) rule.selectorText = original;
}

export function startRuntimeCssPatches(host: Host) {
  const patches = new Map<CSSStyleRule, Patch>();
  const mirroredWraps = new Set<Element>();
  const mirroredAnchors = new Set<Element>();
  let watchedSelector = "";
  let hasPeekRules = false;
  let peeks: Element[] = [];
  let timer: number | undefined;
  let sequence = 0;

  const syncClass = (current: Set<Element>, next: Set<Element>, name: string) => {
    for (const element of current) if (!next.has(element)) element.classList.remove(name);
    current.clear();
    for (const element of next) {
      if (!element.classList.contains(name)) element.classList.add(name);
      current.add(element);
    }
  };
  const syncMirrors = () => {
    const wraps = new Set<Element>();
    const anchors = new Set<Element>();
    peeks = hasPeekRules ? [...document.querySelectorAll(peekSelector)] : [];
    for (const peek of peeks) {
      if (peek.parentElement) wraps.add(peek.parentElement);
      const parent = peek.closest(controlsSelector)?.parentElement;
      if (parent) anchors.add(parent);
    }
    syncClass(mirroredWraps, wraps, peekWrap);
    syncClass(mirroredAnchors, anchors, peekAnchor);
  };
  const syncParked = () => {
    for (const patch of patches.values()) {
      if (!patch.target) continue;
      const { rule, original, replacement, target, witness } = patch;
      if (witness?.isConnected && witness.matches(target)) continue;
      patch.witness = document.querySelector(target);
      if (patch.witness) restore(patch);
      else if (rule.selectorText === original) rule.selectorText = replacement;
    }
  };
  const scan = () => {
    const seen = new Set<CSSStyleRule>();
    for (const sheet of document.styleSheets) {
      try {
        walkRules(sheet.cssRules, rule => {
          const original = rule.selectorText;
          const known = patches.get(rule);
          if (known && (original === known.original || original === known.replacement)) {
            seen.add(rule);
            return;
          }
          patches.delete(rule);
          const mirror = peekRules.get(original);
          const target = mirror ? undefined : dormantTarget(original);
          if (!mirror && (!target || document.querySelector(target))) return;
          const replacement = mirror ?? `lyssna-perf-dormant-rt-${++sequence}`;
          rule.selectorText = replacement;
          if (rule.selectorText !== replacement) return;
          patches.set(rule, { rule, original, replacement, target });
          seen.add(rule);
        });
      } catch { /* Cross-origin stylesheets do not expose their rules. */ }
    }
    for (const [rule, patch] of patches) {
      if (seen.has(rule)) continue;
      restore(patch);
      patches.delete(rule);
    }
    hasPeekRules = [...patches.values()].some(patch => !patch.target);
    const targets = new Set<string>();
    const attributes = new Set(["class", "id", "data-testid"]);
    for (const patch of patches.values()) {
      const target = patch.target ?? peekSelector;
      targets.add(target);
      for (const [, name] of target.matchAll(/\[([\w-]+)/g)) attributes.add(name);
    }
    watchedSelector = [...targets].join(",");
    if (watchedSelector) body.observe(document.body, {
      childList: true, subtree: true, attributeFilter: [...attributes],
    });
    else body.disconnect();
    syncMirrors();
    syncParked();
  };
  const scheduleScan = () => {
    if (timer !== undefined) return;
    timer = window.setTimeout(() => { timer = undefined; scan(); }, 500);
  };
  const body = new MutationObserver(records => {
    if (!watchedSelector) return;
    const touchesTarget = (node: Node) => node instanceof Element &&
      (node.matches(watchedSelector) || !!node.querySelector(watchedSelector));
    const touched = records.some(record => record.type === "attributes"
      ? record.target instanceof Element &&
        (record.target.matches(watchedSelector) ||
          (hasPeekRules && record.attributeName === "data-testid" && !!record.target.querySelector(peekSelector)))
      : [...record.addedNodes, ...record.removedNodes].some(touchesTarget));
    const removed = peeks.some(peek => !peek.isConnected || !peek.matches(peekSelector)) ||
      [...patches.values()].some(({ witness, target }) => witness && target &&
        (!witness.isConnected || !witness.matches(target)));
    if (!touched && !removed) return;
    syncMirrors();
    syncParked();
  });
  const head = new MutationObserver(scheduleScan);
  head.observe(document.head, { childList: true, subtree: true, characterData: true });
  const stopRoute = host.watchViewSwitch(scheduleScan);
  const late = window.setTimeout(scan, 1500);
  scan();
  return () => {
    stopRoute();
    body.disconnect();
    head.disconnect();
    window.clearTimeout(timer);
    window.clearTimeout(late);
    for (const patch of patches.values()) restore(patch);
    hasPeekRules = false;
    syncMirrors();
    patches.clear();
  };
}
