# Lyssna Lyrics cleanup checklist

Audit of `f4615d94` on 2026-12-24. Use the [code map](code-map.md) to find a feature. Unlinked plugin paths are relative to [src](src). Line numbers refer to the audited revision.

**Start with the editor helpers and duplicate CSS.** I found no whole plugin module or runtime package I would remove. Review the [desktop importer](#desktop-sync) before using it again. It can overwrite plugin changes. The hidden calibrator is excluded.

## 1. Remove unused code

These candidates have no consumer in the plugin or its build scripts. Each item can be reviewed independently.

- [ ] In [ttml-creator-model.ts](src/creator/ttml-creator-model.ts), remove `geniusMissing` (919), `geniusLeads` (1103) and `geniusEchoes` (1107) and their attached comments. Keep `geniusGaps` and `geniusDisputes`. The live `geniusChanges` path calls both directly at 1308 and 1348.
- [ ] In the same file, remove `dropTrailingSpace` (2486) and `insertLines` (2889). Paste uses `insertCopiedLines` in [ttml-creator.tsx](src/creator/ttml-creator.tsx). Keep `parseText` and the live spacing operations.
- [ ] Remove the unused outer `at` parameter in `geniusVoices` at 1247. The inner index at 1255 still selects the singer for each word.
- [ ] Simplify `readingsFrom` (3995-4061). Its only caller, `autoRomanize` at editor line 1845, reads `.lyrics`. Return the lyrics directly, update the caller and remove the unused `matched` counter. Preserve the matching logic.
- [ ] Remove the unused `getSetting` import from [plugin.tsx](src/plugin.tsx) at 54, the unused `openAudio` binding in the editor at 531 and the `SavedTrack` type at [playlist-recordings.ts](src/creator/playlist-recordings.ts) line 46. Keep the audio provider and [bar button](src/creator/ttml-bar.tsx).
- [ ] Remove only the top-level `track` prop from [LoadTtml](src/lyssna/load-ttml.tsx) at 142 and 166 and its JSX argument in `plugin.tsx` at 1625. Local recording matching still needs `localRecording.track` and the `Track` type.

## 2. Trim CSS and exports

- [ ] Remove the earlier copy at 1321-1363 in [ttml-creator.css](src/creator/ttml-creator.css). Lines 3159-3201 repeat all 43 lines, seven rules in the same scope. Keep the later copy to preserve cascade order. The split dialog still uses the classes.
- [ ] Remove `.review-panel .review-presence` at [review.css](src/creator/review.css) line 674 and `.lyssna-lyrics-view .lyrics-settings .file-input` at [view.css](src/view.css) line 3026. Commits `a548b2e9` and `ab088684` removed their markup. No replacement use surfaced.
- [ ] Drop six unused re-exports. [audio.ts](src/creator/audio.ts) line 6 forwards four frequency helpers already available from [spectrum-analysis.js](src/creator/spectrum-analysis.js). The model forwards `LYSSNA_NS` at line 4 and [ttml-keys.tsx](src/creator/ttml-keys.tsx) forwards `KEY_ACTIONS` at 21. Keep the original exports and local imports.
- [ ] Keep implementation details private. In [ttml-saves.ts](src/creator/ttml-saves.ts), `DRAFT_PREFIX`, `VERSION_LIMIT`, `VERSION_INTERVAL_MS`, `Draft` and `staleVersions` are used locally. Remove just their `export` modifiers. Other examples are `averageVoiceColor` in [voice-palette.ts](src/creator/voice-palette.ts) and `differByBeatSubdivision` in [beat-tempo.ts](src/creator/beat-tempo.ts).
- [ ] Combine repeated imports from the same module in `creator/stored-data-settings.tsx` (8, 14), `creator/ttml-creator.tsx` (59, 60), `creator/ttml-keys.tsx` (5, 13) and `creator/ttml-tour.tsx` (1, 12). Move the model's plain text comment at 180 to `parseText` and the deletion comment at 2898 to `deletePicked`.

## 3. Trim the legacy word timing adapter

[word-sync.ts](src/word-sync.ts) is the only module calling the conversion functions in [experimental-word-sync.ts](src/experimental-word-sync.ts). These candidates depend on the actual shapes passed by the adapter. Handle them separately from the simple deletions above.

- [ ] Remove the unused `GibberishText` field and its formatting branches from the legacy engine. Neither input builder at 17-35 supplies it, and `normalizedOutput` at 114-141 never reads it. Preserve `TransliteratedText` for romanization. The user-facing Gibberish filter runs later in [word-filter.ts](src/lyssna/word-filter.ts), called from `plugin.tsx` at 334.
- [ ] Review the `Type === "Line"` branch of `ExtractBracketBackgroundVocals` (1563-1581) and its `lineTimingOnly` result flag. The direct call at `word-sync.ts:155` requires word timing and passes `"Syllable"`. The Apple repair path at 1649 also requires `"Syllable"` through the guard at 1450. No other external call reaches that branch. Keep the separate line timing logic in the TTML Creator.
- [ ] Remove `experimentalWordSyncSource` (1416 and 1438) if the legacy interface can change. It is forwarded internally but never read by the adapter. Keep `experimentalWordSync`, which marks estimated timings, and the original synced state, which determines `estimated_lines`.

## 4. Make features easier to find

Do these moves separately from deleting code. The biggest files have different reasons to change.

| File | Lines | Why it slows navigation |
| --- | ---: | --- |
| `creator/ttml-creator.tsx` | 5,387 | One component contains menus, storage, keyboard handling, upload logic and several layouts. |
| `creator/ttml-creator-model.ts` | 4,362 | 23 modules reference the model, including type imports. Its exports cover text parsing, timing, singer assignment and serialization. |
| `plugin.tsx` | 2,632 | 98 local modules supply value imports. A lyric refresh investigation starts in the same file as Spotify mounting and teardown. |

- [ ] Rename [whats-new-panel.tsx](src/whats-new-panel.tsx) to `creator/sync-feedback.tsx`. Its only exported component is `SyncFeedback`, used by [review-panel.tsx](src/creator/review-panel.tsx). The actual `WhatsNewPanel` is in [whats-new-releases.tsx](src/whats-new-releases.tsx). Share their identical `newsDate` formatter without importing one panel into the other.
- [ ] Break the circular import `host.ts:7 -> lyssna-api.ts:4 -> diagnostics.ts:2 -> diagnostic-environment.ts:2 -> host.ts`. Move [retryAfterMs](src/lyssna-api.ts) (38-43) into a standalone module and import it directly in the host and API. Excluding that edge left no cycles among static imports after ignoring explicit type-only imports. This is a dependency cleanup, with no runtime failure established.
- [ ] Extract `useTrackLyrics` (136-289) and `provisionalLyricsDelayMs` (121) from [plugin.tsx](src/plugin.tsx) into `use-track-lyrics.ts`. The delay is the hook's only dependency on another declaration in this file. Keep the request generation, timers and event cleanup together. Four views use the hook.
- [ ] Move `romanizeRequest` through `applyRomanized` (3908-4113) into `creator/ttml-readings.ts`. The only dependencies declared elsewhere in the model are the `CreatorLine` type and `isSectionLine`. Share that predicate and update both the editor and [romanization-view.ts](src/creator/romanization-view.ts). Leave the Genius alignment and TTML serializer in place for now. They depend on many more model helpers.

## 5. Consolidate repeated behavior

- [ ] [customMenu.ts](src/enhancements/features/playlistMenu/customMenu.ts) 96-121. Choose native or fallback playlists per folder, then map once. A loaded empty list must stay empty. Only fall back for a missing entry or unloaded folders.
- [ ] [ttml-creator.tsx](src/creator/ttml-creator.tsx) 4357 and 4467. Define the Auto romanize button once beside `translateButton` and `splitButtons`. Keep the pinned shortcut check and busy state in both layouts.
- [ ] In the editor's `onKey`, share the deletion action at 2889-2896 and 2907-2914. Both update the same lines, cursor and selections. Keep the shortcut conditions in their current order. Ctrl shortcuts and writing mode handle different keys.
- [ ] [ttml-word-menu.tsx](src/creator/ttml-word-menu.tsx) 181, 409, 553. Share the Escape listener for Replace, Split and Reading Split. Reading Split currently listens on global `window`. The others use the creator's `view`. Treat aligning the target as a behavior change. Preserve capture and cleanup. `useCreatorMenuDismiss` also dismisses on blur and outside clicks.
- [ ] [captured-replay.ts](src/creator/captured-replay.ts) 99 and 106. Share the identical IndexedDB request wrapper with [spectrum-storage.ts](src/creator/spectrum-storage.ts) at 42 and the transaction wrapper with [motion-artwork-storage.ts](src/motion-artwork-storage.ts) at 21. Keep database versions and stores local. Draft saves also reject on `onerror`.
- [ ] [lyssna-presence.ts](src/lyssna-presence.ts) 50. Reuse the retry header parser while preserving the one-minute minimum. [lyssna-events.ts](src/lyssna-events.ts) at 57 only accepts numeric seconds. Adding date handling there changes behavior.
- [ ] [recorded-spectrum-worker.ts](src/creator/recorded-spectrum-worker.ts) 25 and [captured-replay.ts](src/creator/captured-replay.ts) 239. Consider sharing the signed 24-bit sample reader and scale in a worker-safe module. One caller wants integers, the other normalized samples. Preserve 16-bit and older Opus recordings. Keep this separate from gap repair.

## Desktop sync

**Resolve before refreshing the desktop snapshot.** [The importer](scripts/sync-app.mjs) defaults to the neighboring checkout's HEAD. I compared its file list and literal section boundaries against Git objects without running it.

| Desktop revision | Section pairs found | Missing direct inputs |
| --- | ---: | --- |
| [Recorded revision](src/lyssna/UPSTREAM) `1a96c0f0` | 33 of 33 | None from the 20-file list |
| Local desktop HEAD `9d07c908` | 21 of 33 | `frontend/gibberish-dictionary.ts` |

- [ ] Fix the first missing end marker, `.album-grid.all {` at script line 71, plus the component marker at 110, nine settings sections at 172-191 and the gravity marker at 216. Check all inputs and replacement counts before writing. Generate a preview diff in a temporary directory.
- [ ] Preserve plugin edits before copying. Even at the recorded revision, 9 of the 14 files copied without individual transformations differ from the plugin after normalizing line endings. They are `animator-tuning.ts`, `artwork-color.ts`, `highlighter.tsx`, `lyric-motion.ts`, `lyric-word.tsx`, `space-gravity.ts`, `toolbar-icons.tsx`, `window-activity.ts` and `word-filter.ts`. Both [lyric-motion.ts](src/lyssna/lyric-motion.ts) and [space-gravity.ts](src/lyssna/space-gravity.ts) now call the lyric engine.
- [ ] Deduplicate `AppleOriginal` in the template at script lines 39 and 45. Preserve [plugin types](src/lyssna/types.ts) for singer assignment, voice colors, pending revisions and reviewers. Using the old desktop type slice also brings back `Contributor.discord`. The plugin currently omits that field.
- [ ] Review desktop-only styles at the import boundary. [lyrics.css](src/lyssna/lyrics.css) 1777-1920 covers desktop library layouts. [settings.css](src/lyssna/settings.css) includes nightly update UI around 1190-1311. No matching plugin markup surfaced for those groups. Keep the shared `.playlist-refreshing` animation used by [submission-playlist.tsx](src/submission-playlist.tsx) at 768.
- [ ] Decide how to maintain desktop copies before trimming `frameCap` in [frame-cap.ts](src/lyssna/frame-cap.ts) or `mergeLyrics` in [transfer-format.ts](src/lyssna/transfer-format.ts). Neither has a plugin caller. Both files are importer outputs.

## Keep unless ownership changes

- **Generated bindings and fallbacks.** [The lyric engine](src/lyssna/lyric-engine/index.ts) initializes WebAssembly when allowed. The plugin directly uses 8 of the 46 named classes and functions exposed by [the bindings](src/lyssna/lyric-engine/lyric_engine.d.ts), excluding initialization. A smaller binding surface needs a reproducible build from [Rust sources](crates/lyric-engine) first. Keep the JavaScript fallback. No bundle size saving was measured.
- **Historical romanization assets.** The [current manifest](src/lyssna/romanization-asset.json) points to `53af4f5194e0`. Earlier manifests in `1944c8a4` and `d9dce5af` name `21d3ee91e92d` and `a73fcf68fb4e`. [The worker](src/lyssna/romanization-worker.js) fetches by filename from branches including master. Removing old assets can break installed builds.
- **External entry points.** Keep the [Beat Saber API](src/beatsaber-lyrics.ts), [release dialog previews](src/release-notices.tsx), host JSX runtime, worklet callbacks and worker files. Some callers are outside the normal import graph.
- **Dynamic styling and diagnostics.** Keep generated `drop-*`, `part-bar-*`, `lyssna-npv-artist-*` and Spotify host selectors. Keep `inspectedFrames` in recording summaries. [spotify-capture.ts](src/creator/spotify-capture.ts) at 441 spreads the entire edges object into diagnostics.

## Scope and confidence

Codegraph, TypeScript syntax and symbol references, import reachability, PostCSS rule comparisons, repository searches and Git history informed this review. All 323 tracked non-declaration JS and TS source files are reachable including the Vite JSX alias, workers and two type-only modules. I reviewed 21 stylesheets and found source references for all 12 runtime dependencies.

This was a static review. It cannot prove which paths execute in Spotify, measure latency or predict bundle savings. Each checkbox is a proposal. No plugin code was removed.
