export function ReviewSkeleton({ rows, loading = true, label = "Loading submissions" }: { rows: number; loading?: boolean; label?: string }) {
  return (
    <div className="review-skeleton" role={loading ? "status" : undefined} aria-label={loading ? label : undefined}>
      <ul className="review-list" aria-hidden="true">
        {Array.from({ length: rows }, (_, index) => (
          <li key={index}>
            <span className="review-cover" />
            <span className="review-skeleton-lines"><span /><span /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
