import { memo, useMemo, useState } from "react";
import { readLocalJson } from "../local-storage";
import { isString } from "../value-types";
import type { DraftAssist } from "./assist";
import { saveCreatorPreference } from "./preference-event";
import {
  addMissing,
  fixFromGenius,
  geniusChanges,
  type CreatorLine,
  type GeniusChanges,
  type GeniusKind,
} from "./ttml-creator-model";

export interface DraftReview {
  uri: string;
  before: CreatorLine[];
  applied: CreatorLine[];
  text: string;
  page?: DraftAssist["genius"];
  kind: GeniusKind;
}

const ignoredKey = "lyssna.ttml-ignored-genius";

// Keep this state in Creator across reviews, even when storage is unavailable.
export function readIgnoredGenius(): string[] {
  try {
    const stored = readLocalJson(ignoredKey);
    return Array.isArray(stored) ? stored.filter(isString) : [];
  } catch { return []; }
}

type Difference = GeniusChanges["differs"][number];
const differenceKey = (uri: string, item: Difference) => JSON.stringify([uri, item.text, item.genius]);

/** Review the Genius changes alongside the draft without rebuilding the
 * list on cursor movement, scrolling or other unrelated editor updates. */
export const GeniusReview = memo(function GeniusReview({
  review, lines, setLines, ignored, setIgnored, record, onGo, onKeep, onUndo,
}: {
  review: DraftReview;
  lines: CreatorLine[];
  setLines: (lines: CreatorLine[]) => void;
  ignored: string[];
  setIgnored: (keys: string[]) => void;
  record: (features: DraftAssist["features"], page?: DraftAssist["genius"]) => void;
  onGo: (line: number) => void;
  onKeep: () => void;
  onUndo: () => void;
}) {
  const changes = useMemo(() => geniusChanges(review.before, lines, review.text, review.kind), [review, lines]);
  // Reuse serialized keys while the reviewer dismisses more differences.
  const hasIgnored = ignored.length > 0;
  const keys = useMemo(() => hasIgnored
    ? changes.differs.map(item => differenceKey(review.uri, item))
    : undefined, [changes, review.uri, hasIgnored]);
  const differs = useMemo(() => {
    if (!keys?.length) return changes.differs;
    const hidden = new Set(ignored);
    return changes.differs.filter((_, i) => !hidden.has(keys[i]));
  }, [changes, ignored, keys]);
  // Once the draft was edited by hand, Undo would discard those edits.
  const canUndo = review.before !== review.applied && lines === review.applied;
  const onIgnore = (item: Difference) => {
    const next = [...ignored.slice(-499), differenceKey(review.uri, item)];
    setIgnored(next);
    saveCreatorPreference(ignoredKey, JSON.stringify(next));
  };
  const onFix = (at: number, genius: string) => {
    const fixed = fixFromGenius(lines[at], genius);
    if (!fixed) return;
    record(["genius_lyrics"], review.page);
    const next = lines.slice();
    next[at] = fixed;
    setLines(next);
  };
  const setBackground = (chosen: GeniusChanges["leads"], background: boolean) => {
    const next = lines.slice();
    for (const { line } of chosen) next[line] = { ...lines[line], background };
    setLines(next);
  };
  const go = (line: number, label: string, key: string | number) => (
    <button
      key={key}
      className="ttml-review-chip"
      title={`Go to line ${line + 1}`}
      onClick={() => onGo(line)}
    >
      {label}
    </button>
  );
  const plural = (count: number, one: string, many: string) =>
    `${count} ${count === 1 ? one : many}`;
  const [showEarlier, setShowEarlier] = useState(false);
  const title =
    changes.kind === "sections" ? "Sections from Genius" : "Fix lyrics from Genius";
  return (
    <div
      className="ttml-dialog ttml-review"
      role="dialog"
      aria-label={title}
    >
      <h3>{title}</h3>
      {changes.kind === "sections" && (
        <section>
          <h4>
            {changes.sections.length
              ? plural(changes.sections.length, "section", "sections")
              : "No new sections"}
          </h4>
          <div className="ttml-review-chips">
            {changes.sections.map((each, index) =>
              go(each.line, `${each.line + 1} · ${each.part}`, index),
            )}
          </div>
        </section>
      )}
      {changes.kind === "lyrics" &&
        !changes.backgrounds.length &&
        !changes.commas.length &&
        !changes.leads.length &&
        !changes.echoes.length &&
        !changes.missing.length &&
        !differs.length && (
          <section>
            <h4>Your lyrics match Genius</h4>
          </section>
        )}
      {changes.backgrounds.length > 0 && (
        <section>
          <h4>
            Moved to background vocals ({changes.backgrounds.length})
          </h4>
          <div className="ttml-review-chips">
            {changes.backgrounds.map((each, index) =>
              go(each.line, `${each.line + 1} · ${each.text}`, index),
            )}
          </div>
        </section>
      )}
      {changes.singers.map((group) => (
        <section key={group.voice}>
          <h4>
            Sung by {group.voice} ({plural(group.lines.length, "line", "lines")})
          </h4>
          <div className="ttml-review-chips">
            {group.lines.map((line) => go(line, `${line + 1}`, line))}
          </div>
        </section>
      ))}
      {changes.leads.length > 0 && (
        <section>
          <h4>Background lines Genius sings as main lines</h4>
          <div className="ttml-review-chips">
            {changes.leads.map((each) =>
              go(each.line, `${each.line + 1} · ${each.text}`, each.line),
            )}
          </div>
          <button
            className="ttml-review-action"
            onClick={() => setBackground(changes.leads, false)}
          >
            Make {changes.leads.length === 1 ? "it a main line" : "them main lines"}
          </button>
        </section>
      )}
      {changes.echoes.length > 0 && (
        <section>
          <h4>Main lines Genius has in brackets</h4>
          <div className="ttml-review-chips">
            {changes.echoes.map((each) =>
              go(each.line, `${each.line + 1} · ${each.text}`, each.line),
            )}
          </div>
          <button
            className="ttml-review-action"
            onClick={() => setBackground(changes.echoes, true)}
          >
            Make {changes.echoes.length === 1 ? "it a background vocal" : "them background vocals"}
          </button>
        </section>
      )}
      {changes.missing.length > 0 && (
        <section>
          <h4>On Genius but missing from your draft</h4>
          <div className="ttml-review-chips">
            {changes.missing.map((each, index) =>
              go(
                Math.max(each.after, 0),
                `${each.after + 1} · ${each.background ? `(${each.text})` : each.text}`,
                index,
              ),
            )}
          </div>
          <button className="ttml-review-action" onClick={() => setLines(addMissing(lines, changes.missing))}>
            Add {changes.missing.length === 1 ? "it" : "them"}, untimed
          </button>
        </section>
      )}
      {differs.length > 0 && (
        <section>
          <h4>Differs from Genius</h4>
          <div className="ttml-review-chips">
            {differs.map((each) => (
              <span key={each.line} className="ttml-review-pair">
                {go(each.line, `${each.line + 1} · Genius: ${each.genius}`, "go")}
                {each.fixable && (
                  <button
                    className="ttml-review-chip primary"
                    title="Put in what this line lacks; timings stay"
                    onClick={() => onFix(each.line, each.genius)}
                  >
                    Fix
                  </button>
                )}
                <button
                  className="ttml-review-chip"
                  title="Genius has it wrong; stop pointing this out"
                  onClick={() => onIgnore(each)}
                >
                  Ignore
                </button>
              </span>
            ))}
          </div>
        </section>
      )}
      {changes.commas.length > 0 && (
        <section>
          <h4>Removed a comma left at the end of the line</h4>
          <div className="ttml-review-chips">
            {changes.commas.map((line) => go(line, `${line + 1}`, line))}
          </div>
        </section>
      )}
      {changes.mixed.length > 0 && (
        <section>
          <h4>Words sung by another voice</h4>
          <div className="ttml-review-chips">
            {changes.mixed.map((line) => go(line, `${line + 1}`, line))}
          </div>
        </section>
      )}
      {changes.earlier.length > 0 && (
        <section>
          <button
            className="ttml-review-action"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier(!showEarlier)}
          >
            {showEarlier ? "Hide" : "Show"} what was already there (
            {changes.earlier.length})
          </button>
          {showEarlier && (
            <div className="ttml-review-chips">
              {changes.earlier.map((each, index) =>
                go(each.line, `${each.line + 1} · ${each.label}`, index),
              )}
            </div>
          )}
        </section>
      )}
      <div className="ttml-dialog-row end">
        {canUndo && (
          <button onClick={() => { onUndo(); onKeep(); }} title="Put the draft back as it was">
            Undo
          </button>
        )}
        <button className="primary" onClick={onKeep}>
          Keep
        </button>
      </div>
    </div>
  );
});
