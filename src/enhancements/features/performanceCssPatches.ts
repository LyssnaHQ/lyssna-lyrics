import { changedTreeMatches, findMatch, isElement, someNode } from "../dom";
// Adapted from 10k-Reaper's Performance Adviser. See docs/THIRD_PARTY_NOTICES.md.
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

// Only dormantTarget's simple positive selectors go through this index.
// One matching element keeps every rule for the same condition active.
function trackConditions(targets: Map<string, Target>) {
  let missingSelector = "";
  const witnesses = new Set<Element>();
  const classes = new Set<string>();
  let anyClass = false;
  function rebuild() {
    witnesses.clear();
    classes.clear();
    anyClass = document.compatMode === "BackCompat";
    const missing: string[] = [];
    for (const [target, { witness }] of targets) {
      if (witness) { witnesses.add(witness); continue; }
      missing.push(target);
      // A new match from a class change must have this leading class.
      // Use the selector engine for unindexed class conditions.
      const first = /^\.([\w-]+)/.exec(target);
      if (first) classes.add(first[1]);
      else if (target.includes(".") || /\[class\b/i.test(target)) anyClass = true;
    }
    missingSelector = missing.join(",");
  }

  const relevantClass = (el: Element) => {
    if (anyClass) return true;
    if (!classes.size) return false;
    for (const token of el.classList) {
      if (classes.has(token)) return true;
    }
    return false;
  };

  // With no element, check for removals. An attribute change is local,
  // while an inserted subtree may introduce several distinct matches.
  function reconcile(el?: Element, attribute?: string | null) {
    const deep = !attribute;
    const added = el && missingSelector && (attribute !== "class" || relevantClass(el)) &&
      findMatch(el, missingSelector, deep) && document.contains(el) ? el : null;
    const mayLoseMatch = el ? witnesses.has(el) : witnesses.size > 0;
    if (!added && !mayLoseMatch) return false;
    let changed = false;
    for (const [target, group] of targets) {
      const { witness } = group;
      if (witness) {
        if (el) {
          if (el !== witness || el.matches(target)) continue;
        } else if (document.contains(witness)) continue;
        group.witness = document.querySelector(target);
      } else {
        if (!added) continue;
        group.witness = findMatch(added, target, deep);
        if (!group.witness) continue;
      }
      changed = true;
      if (!!witness !== !!group.witness) {
        for (const patch of group.rules) setActive(patch, !!group.witness);
      }
    }
    return changed;
  }

  return [rebuild, reconcile] as const;
}

export function startRuntimeCssPatches(host: Host) {
  const patches = new Map<CSSStyleRule, Patch>();
  const targets = new Map<string, Target>();
  const mirroredWraps = new Set<Element>();
  const mirroredAnchors = new Set<Element>();
  const [indexConditions, updateConditions] = trackConditions(targets);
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
  const scan = () => {
    const seen = new Set<CSSStyleRule>();
    // The document observer keeps existing matches live between scans.
    // Refresh the rule lists without querying each target again.
    for (const group of targets.values()) group.rules.length = 0;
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
      for (const [, name] of target.matchAll(/\[([\w-]+)/g)) attributes.add(name).add(name.toLowerCase());
    }
    indexConditions();
    if (targets.size || hasPeekRules) body.observe(document, {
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
    let changed = false;
    let removed = false;
    let mirrors = false;
    let previous: MutationRecord | undefined;
    for (const record of records) {
      if (record.type === "attributes") {
        const el = record.target;
        if (!(el instanceof Element)) continue;
        if (previous?.target === el && previous.attributeName === record.attributeName) continue;
        previous = record;
        if (updateConditions(el, record.attributeName)) changed = true;
        if (hasPeekRules && !mirrors) {
          if (record.attributeName === "class") {
            mirrors = el.classList.contains("track-peek") !== peeks.includes(el) ||
              (mirroredWraps.has(el) && !el.classList.contains(peekWrap)) ||
              (mirroredAnchors.has(el) && !el.classList.contains(peekAnchor));
          }
          if (record.attributeName === "data-testid") mirrors = !!el.querySelector(peekSelector);
        }
      } else {
        removed ||= someNode(record.removedNodes, isElement);
        for (const el of record.addedNodes) {
          if (!(el instanceof Element)) continue;
          if (updateConditions(el)) changed = true;
          if (hasPeekRules && !mirrors) mirrors = !!findMatch(el, peekSelector);
        }
      }
    }
    if (removed && updateConditions()) changed = true;
    if (mirrors || (removed && peeks.some(el => !document.contains(el)))) syncMirrors();
    if (changed) indexConditions();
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
    indexConditions();
  };
}
