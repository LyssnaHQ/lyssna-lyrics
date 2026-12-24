# Lyssna Lyrics cleanup checklist

Completed 30 items from the [original audit](https://github.com/LyssnaHQ/lyssna-lyrics/blob/afe7cd45/cleanup.md). See the [code map](code-map.md) for current locations. The hidden calibrator and manual offset are unchanged.

## Editor

- [x] Remove three unused Genius helpers. Keep gap and dispute detection.
- [x] Remove `dropTrailingSpace` and `insertLines`. Keep the active paste path.
- [x] Remove the unused outer singer index in `geniusVoices`.
- [x] Return lyrics directly from `readingsFrom` and remove the unused match count.
- [x] Remove unused settings, audio and playlist bindings.
- [x] Drop the unused `LoadTtml` track prop. Keep recording track matching.

## CSS and exports

- [x] Keep only the later copy of the split dialog rules.
- [x] Remove obsolete review presence and file input selectors.
- [x] Drop six redundant re-exports.
- [x] Keep draft, color and beat helpers private to their modules.
- [x] Consolidate imports and move comments to the functions they describe.

## Legacy word timing

- [x] Remove unused Gibberish formatting. Keep the [visible filter](src/lyssna/word-filter.ts).
- [x] Remove the unreachable line-only branch of bracket vocal extraction.
- [x] Remove unused timing source metadata. Preserve estimated timing flags.

## Navigation

- [x] Move [sync feedback](src/creator/sync-feedback.tsx) into the creator and share [date formatting](src/news-date.ts).
- [x] Break the host and API import cycle with [retry-after.ts](src/retry-after.ts).
- [x] Extract [lyric lookup and refresh](src/use-track-lyrics.ts) from the plugin entry point.
- [x] Move [romanization matching](src/creator/ttml-readings.ts) out of the creator model.

## Shared behavior

- [x] Map playlists once and preserve loaded empty folders.
- [x] Share the Auto romanize button across editor layouts.
- [x] Share editor selection deletion while preserving shortcut order.
- [x] Handle Escape in the owning editor window for Replace, Split and Reading Split.
- [x] Share [IndexedDB request and transaction helpers](src/indexed-db.ts).
- [x] Reuse retry parsing for presence while preserving the one-minute minimum.
- [x] Share [signed PCM24 decoding](src/creator/pcm24.ts) across replay and spectrum analysis.

## Desktop sync

- [x] Replace brittle section matching with a [temporary preview](scripts/sync-app.mjs).
- [x] Use the plugin as the local side of each three-way merge. Separate conflicts from the patch.
- [x] Retire the duplicate `AppleOriginal` template. Review type changes manually to preserve plugin voice colors, singer assignments, reviewers and pending revisions.
- [x] Remove desktop library and nightly update styles. Keep playlist refresh animation.
- [x] Remove unused `frameCap` and `mergeLyrics` helpers.

The preview from `1a96c0f0` to `9d07c908` found 16 files with conflicts. No desktop changes were applied. Keep the local Gibberish dictionary until the plugin supports the desktop engine calls.

## Keep unless ownership changes

- **Generated bindings and fallbacks.** [The lyric engine](src/lyssna/lyric-engine/index.ts) initializes WebAssembly when allowed. The plugin directly uses 8 of the 46 named classes and functions exposed by [the bindings](src/lyssna/lyric-engine/lyric_engine.d.ts), excluding initialization. A smaller binding surface needs a reproducible build from [Rust sources](crates/lyric-engine) first. Keep the JavaScript fallback. No bundle size saving was measured.
- **Historical romanization assets.** The [current manifest](src/lyssna/romanization-asset.json) points to `53af4f5194e0`. Earlier manifests in `1944c8a4` and `d9dce5af` name `21d3ee91e92d` and `a73fcf68fb4e`. [The worker](src/lyssna/romanization-worker.js) fetches by filename from branches including master. Removing old assets can break installed builds.
- **External entry points.** Keep the [Beat Saber API](src/beatsaber-lyrics.ts), [release dialog previews](src/release-notices.tsx), host JSX runtime, worklet callbacks and worker files. Some callers are outside the normal import graph.
- **Dynamic styling and diagnostics.** Keep generated `drop-*`, `part-bar-*`, `lyssna-npv-artist-*` and Spotify host selectors. Keep `inspectedFrames` in recording summaries. [spotify-capture.ts](src/creator/spotify-capture.ts) at 441 spreads the entire edges object into diagnostics.
