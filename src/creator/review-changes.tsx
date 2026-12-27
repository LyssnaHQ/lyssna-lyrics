import { memo } from "react";
import type { reviewChanges } from "./review-diff";
import { formatReviewQuote, reviewQuoteType } from "./review-quotes";

export const ReviewChanges = memo(function ReviewChanges({ diff, canQuote }: {
  diff?: ReturnType<typeof reviewChanges> | null;
  canQuote: boolean;
}) {
  return (
    <section className="review-section">
      <h4>Changes</h4>
      {!!diff?.kinds.length && (
        <ul className="review-kinds">
          {diff.kinds.map(({ kind, lines }) => (
            <li key={kind}>
              {kind}{" "}
              <span>
                {lines} {lines === 1 ? "line" : "lines"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {diff === undefined ? (
        <p className="review-empty">Comparing…</p>
      ) : diff === null ? (
        <p className="review-empty">
          Couldn't compare with the live lyrics.
        </p>
      ) : !diff.rows.length ? (
        !diff.kinds.length && (
          <p className="review-empty">
            No line changes; only song details differ.
          </p>
        )
      ) : (
        <ol className="review-diff">
          {diff.rows.map(({ index, kind, text }) => {
            const draggable = canQuote && !!text.trim();
            return <li key={index} data-kind={kind} draggable={draggable || undefined}
              title={draggable ? "Drag into the decision note to quote" : undefined}
              onDragStart={draggable ? event => {
                event.dataTransfer.setData(reviewQuoteType, formatReviewQuote({ text, startsMs: [] }));
                event.dataTransfer.effectAllowed = "copy";
              } : undefined}>
              {text || "(empty line)"}
            </li>;
          })}
        </ol>
      )}
    </section>
  );
});
