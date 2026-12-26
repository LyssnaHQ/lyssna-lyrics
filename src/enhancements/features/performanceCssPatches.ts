import { changedTreeMatches } from "../dom";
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
};

type Target = { rules: Patch[]; witness: Element | null };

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

function setActive({ rule, replacement, original }: Patch, active = true) {
  if (rule.selectorText === (active ? replacement : original)) {
    rule.selectorText = active ? original : replacement;
  }
}

export function startRuntimeCssPatches(host: Host) {
  const patches = new Map<CSSStyleRule, Patch>();
  const targets = new Map<string, Target>();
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
  // Many selectors can share one :has() condition. Only one connected
  // witness is needed to keep every rule for that condition active.
  const lostWitness = () => {
    for (const [target, { witness }] of targets) {
      if (witness && (!witness.isConnected || !witness.matches(target))) return true;
    }
    return false;
  };
  const syncParked = () => {
    for (const [target, group] of targets) {
      const { witness } = group;
      if (witness?.isConnected && witness.matches(target)) continue;
      group.witness = document.querySelector(target);
      if (!!group.witness === !!witness) continue;
      for (const patch of group.rules) setActive(patch, !!group.witness);
    }
  };
  const scan = () => {
    const seen = new Set<CSSStyleRule>();
    targets.clear();
    const groupFor = (target: string) => {
      let group = targets.get(target);
      if (!group) {
        group = { rules: [], witness: document.querySelector(target) };
        targets.set(target, group);
      }
      return group;
    };
    for (const sheet of document.styleSheets) {
      try {
        walkRules(sheet.cssRules, rule => {
          const original = rule.selectorText;
          const known = patches.get(rule);
          if (known && (original === known.original || original === known.replacement)) {
            seen.add(rule);
            return;
          }
          if (known) patches.delete(rule);
          if (!original.includes(":has(")) return;
          const mirror = peekRules.get(original);
          const target = mirror ? undefined : dormantTarget(original);
          if (!mirror && (!target || groupFor(target).witness)) return;
          const replacement = mirror ?? `lyssna-perf-dormant-rt-${++sequence}`;
          rule.selectorText = replacement;
          if (rule.selectorText !== replacement) return;
          const patch = { rule, original, replacement, target };
          patches.set(rule, patch);
          seen.add(rule);
        });
      } catch { /* Cross-origin stylesheets do not expose their rules. */ }
    }
    hasPeekRules = false;
    for (const [rule, patch] of patches) {
      if (!seen.has(rule)) {
        setActive(patch);
        patches.delete(rule);
      } else if (patch.target) {
        const group = groupFor(patch.target);
        group.rules.push(patch);
        setActive(patch, !!group.witness);
      } else hasPeekRules = true;
    }
    const attributes = new Set(["class", "id", "data-testid"]);
    for (const [target, group] of targets) {
      if (!group.rules.length) { targets.delete(target); continue; }
      for (const [, name] of target.matchAll(/\[([\w-]+)/g)) attributes.add(name);
    }
    const selectors = [...targets.keys()];
    if (hasPeekRules) selectors.push(peekSelector);
    watchedSelector = selectors.join(",");
    if (watchedSelector) body.observe(document.body, {
      childList: true, subtree: true, attributeFilter: [...attributes],
    });
    else body.disconnect();
    syncMirrors();
  };
  const scheduleScan = () => {
    if (timer !== undefined) return;
    timer = window.setTimeout(() => { timer = undefined; scan(); }, 500);
  };
  const body = new MutationObserver(records => {
    if (!watchedSelector) return;
    const touched = records.some(record => record.type === "attributes"
      ? record.target instanceof Element &&
        (record.target.matches(watchedSelector) ||
          (hasPeekRules && record.attributeName === "data-testid" && !!record.target.querySelector(peekSelector)))
      : changedTreeMatches(record, watchedSelector));
    if (!touched && !lostWitness() && !peeks.some(peek => !peek.isConnected || !peek.matches(peekSelector))) return;
    if (hasPeekRules) syncMirrors();
    syncParked();
  });
  const head = new MutationObserver(records => {
    if (records.some(record =>
      (record.type === "characterData" ? record.target.parentElement : record.target) instanceof HTMLStyleElement ||
      changedTreeMatches(record, 'style,link[rel~="stylesheet"]'))) scheduleScan();
  });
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
    for (const patch of patches.values()) setActive(patch);
    hasPeekRules = false;
    syncMirrors();
    patches.clear();
    targets.clear();
  };
}
