// API responses can arrive before Review loads. Replay the last nonempty
// header when its policy store starts, then forward even repeated versions
// so a failed request can retry once the backoff has elapsed.
let latest: string | undefined;
let update: ((version: string) => void) | undefined;

export function observeReviewLinkPolicy(version: string | null) {
  if (!version) return;
  latest = version;
  update?.(version);
}

export function bindReviewLinkPolicy(listener: (version: string) => void) {
  update = listener;
  return latest;
}
