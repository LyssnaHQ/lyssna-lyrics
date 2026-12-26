# Lyssna Lyrics code map

Start with the symptom. Follow the named functions when line numbers move. See the [cleanup checklist](cleanup.md) for the audit and proposed changes.

## Lyrics and playback

| Symptom | Where to look |
| --- | --- |
| Wrong source or stale lyrics | Follow [useTrackLyrics](src/use-track-lyrics.ts) from [the page and popout](src/lyrics-view.tsx), [Now Playing](src/now-playing-card.tsx) or [Wrapped captions](src/track-lyrics.tsx). [lyric-sources.ts](src/lyric-sources.ts) selects sources in `readLyricsSelection`. [lyssna-provider.ts](src/lyssna-provider.ts) owns Lyssna lookups and cached revisions. |
| Old lyrics after submit | Follow the refresh path below. Also check [ttml-working.ts](src/creator/ttml-working.ts) for a live draft covering the fetched lyrics. |
| Wrong singer or background vocals | [local-lyrics.ts](src/local-lyrics.ts) parses TTML in `parseLocalTtml`. Check `fromLyrics` and `toLyrics` in [the editor model](src/creator/ttml-creator-model.ts) and `toTtml` in [the exporter](src/creator/ttml-export.ts). Preview and export have different paths. |
| Word color or highlight | [voice-palette.ts](src/creator/voice-palette.ts) handles TTML voice keys and palettes. [use-creator-colors.ts](src/creator/use-creator-colors.ts) keeps the editor palette across timing changes. Check [vocal-lanes.ts](src/creator/vocal-lanes.ts) for overlapping labels, [voice-colors.ts](src/lyssna/voice-colors.ts) for playback and [highlighter-paint.ts](src/lyssna/highlighter-paint.ts) for marker shapes. |
| Marker moves in Space Gravity | [gravity-links.ts](src/lyssna/gravity-links.ts) connects the marker anchors to [gravity-link-trail.ts](src/lyssna/gravity-link-trail.ts). [space-gravity.ts](src/lyssna/space-gravity.ts) handles placement and motion. [gravity-body.ts](src/lyssna/gravity-body.ts) defines word properties, and [gravity-constraints.ts](src/lyssna/gravity-constraints.ts) caches obstacles for each measured field. [lyric-motion.ts](src/lyssna/lyric-motion.ts) handles scroll, blur and springs. Both paths use TypeScript in every host. |
| Lyric movement, timing or text | Trace `useRenderedLyrics` and `TrackLyrics` in [track-lyrics.tsx](src/track-lyrics.tsx), then [renderer.tsx](src/lyssna/renderer.tsx), [lyric-animator.ts](src/lyssna/lyric-animator.ts) and [lyric-motion.ts](src/lyssna/lyric-motion.ts). Check [experimental-word-sync.ts](src/experimental-word-sync.ts) for estimated timings. |
| Behavior differs by window | Check the owning `view`, its document and its clock. See [popout.tsx](src/popout.tsx), [now-playing.ts](src/now-playing.ts) and `LyricsView` in [lyrics-view.tsx](src/lyrics-view.tsx). |

### Playback updates

- [usePosition](src/playback.ts) and the editor share [one frame request per window](src/playback-frames.ts). [LyricsDisplay](src/lyssna/renderer.tsx) sends intermediate frames directly to the animator, ink and countdown. Check [lyric-timeline.ts](src/lyssna/lyric-timeline.ts) when a row changes too soon or too late.
- [AnimationSchedule](src/lyssna/animation-schedule.ts) queues rows by start time. The animator keeps them active until their springs settle. [createLyricRows](src/lyssna/lyric-rows.tsx) keeps the latest fragment per line. [LyricRow](src/lyssna/lyric-row.tsx) renders each changed row and [useDistantRows](src/lyssna/use-distant-rows.ts) tracks placeholder heights by line index.
- [HighlighterWords](src/lyssna/highlighter.tsx) batches reads before painting. [Timing](src/lyssna/highlighter-timing.ts) sets word handoffs. [Layout](src/lyssna/highlighter-layout.ts) measures rows and caches masks between pauses. A resize clears the layout, while a style change invalidates just the affected syllable's motion.
- [gravity-timeline.ts](src/lyssna/gravity-timeline.ts) selects the visible phrases in Space Gravity. Include each new visibility transition in the prepared boundaries so it takes effect during playback and after seeks.

## TTML Creator

[CreatorSurface and CreatorSession](src/creator/surface.tsx) connect Spotify and local audio to [the editor environment](src/creator/environment.ts). [TtmlCreator](src/creator/ttml-creator.tsx) handles interactions and UI. [The model](src/creator/ttml-creator-model.ts) transforms lyrics and timing data.

[Creator text](src/creator/creator-text.ts) handles spacing and timing boundaries. [Genius tokens](src/creator/genius-tokens.ts) reads styles and words. [Word alignment](src/creator/word-alignment.ts) pairs those words with draft positions. [Genius review](src/creator/genius-review.ts) counts existing backgrounds, singers and sections before listing changes.

| Task | Follow these symbols and files |
| --- | --- |
| Follow a playing word | [creator-rows.tsx](src/creator/creator-rows.tsx) caches timing, kana detection and text direction by line identity. Replace changed lines when editing. [creator-timeline.ts](src/creator/creator-timeline.ts) finds overlapping vocals and the cursor. [use-row-window.ts](src/creator/use-row-window.ts) tracks the viewport. [row-slots.tsx](src/creator/row-slots.tsx) reuses plain placeholders. [creator-selection.ts](src/creator/creator-selection.ts) indexes selected words and spaces. |
| Check timing warnings | [timing-progress.ts](src/creator/timing-progress.ts) shares counts between progress and warnings. [ttml-syllables.ts](src/creator/ttml-syllables.ts) applies saved splits and the guide before using the [shared speech rules](vendor/compromise-speech/index.js) from compromise-speech 0.2.0. |
| Reorder line or word actions | Edit `lineMenuGroups` or `menuGroups` in TtmlCreator. [ttml-word-menu.tsx](src/creator/ttml-word-menu.tsx) renders menus and split or replace dialogs. [creator-shortcuts.ts](src/creator/creator-shortcuts.ts) handles pinned shortcuts. |
| Diagnose a late tap | `onKey` passes `event.timeStamp` to `tap`. It calls `read` in CreatorSession and adds both the lyric and tap offsets. Check [playback-clock.ts](src/creator/playback-clock.ts) for position estimation and [ttml-keys.tsx](src/creator/ttml-keys.tsx) for bindings. Space playback also has an `onSpace` listener in CreatorSession. |
| Investigate missing recorded audio | [live-spectrum-processor.js](src/creator/live-spectrum-processor.js) captures audio. [capture-batches.ts](src/creator/capture-batches.ts) checks worklet batches for dropouts. [spotify-capture.ts](src/creator/spotify-capture.ts) handles retry decisions in `skipRecordedAudio`. [recording-origin.ts](src/creator/recording-origin.ts) determines the start. [captured-replay.ts](src/creator/captured-replay.ts) saves packets and reads recorded clips. [recording-timeline.ts](src/creator/recording-timeline.ts) checks interval coverage and gaps. |
| Missing or misplaced spectrogram labels | [TtmlSpectrogram](src/creator/ttml-spectrogram.tsx) uses `inWindow` in [creator-timeline.ts](src/creator/creator-timeline.ts) to find visible lines. [spectrum-labels.ts](src/creator/spectrum-labels.ts) groups the visible words by line. [spectrum-words.tsx](src/creator/spectrum-words.tsx) renders them and handles pointer events. [vocal-lanes.ts](src/creator/vocal-lanes.ts) assigns lanes across the song so labels stay in place during scrolling. |
| Slow spectrogram repaint | [spectrum-tile.tsx](src/creator/spectrum-tile.tsx) shares a staging buffer across tiles in one view. [spectrum-display.ts](src/creator/spectrum-display.ts) maps frequency bands and colors. |
| Beat detection or recording alignment looks wrong | [beat-analysis.ts](src/creator/beat-analysis.ts) finds onsets and scores tempos. [tempo-search.ts](src/creator/tempo-search.ts) narrows the search. [recording-alignment.ts](src/creator/recording-alignment.ts) compares overlapping takes and both sides of a gap. |
| Saved audio sounds right but looks wrong | Check [recording-pcm.ts](src/creator/recording-pcm.ts) for sample conversion, [spectrum-analysis.js](src/creator/spectrum-analysis.js) for the FFT, then [recorded-spectrum-worker.ts](src/creator/recorded-spectrum-worker.ts), [spectrum-storage.ts](src/creator/spectrum-storage.ts) and [spectrum-display.ts](src/creator/spectrum-display.ts). [spectrogram-export.ts](src/creator/spectrogram-export.ts) paints exported images separately. |
| Recover a draft or previous version | [ttml-saves.ts](src/creator/ttml-saves.ts) stores the latest draft in local storage and version history in IndexedDB. [ttml-working.ts](src/creator/ttml-working.ts) controls the live preview. |
| Change romanization | See `autoRomanize` in TtmlCreator, `romanizeRequest`, `readingsFrom` and `applyRomanized` in [ttml-readings.ts](src/creator/ttml-readings.ts), [romanization-view.ts](src/creator/romanization-view.ts) for display and [romanization.ts](src/lyssna/romanization.ts) for the worker interface. |

## Submit, refresh and review

For the review field, start at [review-field.tsx](src/creator/review-field.tsx). [Spelling](src/creator/spelling.ts) uses the optional English dictionary. [Emoji suggestions](src/creator/emoji-shortcodes.tsx) use the bundled shortcode table. [prefix-table.ts](src/prefix-table.ts) expands the emoji and spelling groups built by [compress-text.mjs](scripts/compress-text.mjs).

1. The editor shows [format review](src/creator/format-review.tsx), [credit preview](src/creator/credit-preview.tsx) and [sync differences](src/creator/sync-diff.tsx). Direct upload goes through [Load TTML](src/lyssna/load-ttml.tsx). Both use the terms text from [first-upload-notice.tsx](src/first-upload-notice.tsx).
2. [submitLyssnaTtml](src/lyssna-submission.ts) sends the upload. Check the status and revision before expecting a refresh.
3. [refreshSubmittedLyrics](src/lyric-sources.ts) calls [revalidateLyssnaSong](src/lyssna-provider.ts) and dispatches `lyricsChanged`. In [useTrackLyrics](src/use-track-lyrics.ts), follow `restart`, the request generation and the provisional timer.
4. [review-panel.tsx](src/creator/review-panel.tsx) hosts the review queue and feedback. Check [review-api.ts](src/creator/review-api.ts) for requests, [review-lock.ts](src/creator/review-lock.ts) for ownership and [review-editor.ts](src/creator/review-editor.ts) for editing a submission.
5. `SyncFeedback` lives in [sync-feedback.tsx](src/creator/sync-feedback.tsx). The Spotify releases panel named `WhatsNewPanel` lives in [whats-new-releases.tsx](src/whats-new-releases.tsx).

## Related features

| Task | Entry points |
| --- | --- |
| Diagnose estimated words or bracketed vocals | [word-sync.ts](src/word-sync.ts) converts lyric data for [the legacy timing engine](src/experimental-word-sync.ts) and restores the plugin format. [word-segmentation.ts](src/word-segmentation.ts) chooses the segmentation locale and splits the text. [word-filter.ts](src/lyssna/word-filter.ts) applies text effects afterward. [gibberish.ts](src/lyssna/gibberish.ts) joins words and distributes spellings over timed syllables. [phonetic-spelling.ts](src/lyssna/phonetic-spelling.ts) handles dictionary misses. |
| Export saved recordings | [StoredDataSettings](src/creator/stored-data-settings.tsx) starts [stored-export.ts](src/creator/stored-export.ts). Check [recording-export.ts](src/creator/recording-export.ts) for encoding, [recording-metadata.ts](src/creator/recording-metadata.ts) for tags and [export-recovery.ts](src/creator/export-recovery.ts) for interrupted jobs. |
| Change playlist recording progress | `startPlaylistRecordings` in [playlist-recordings.ts](src/creator/playlist-recordings.ts) is gated by `playlist_recording_progress` in [plugin.tsx](src/plugin.tsx). Recorded sorting also touches [randomPlaylistSort.ts](src/enhancements/features/randomPlaylistSort.ts). |
| Change Spotify menus | [startEnhancements](src/enhancements/index.ts) starts the controllers. Follow [playlistMenu.ts](src/enhancements/features/playlistMenu.ts) into [nativeMenu.ts](src/enhancements/features/playlistMenu/nativeMenu.ts) or [customMenu.ts](src/enhancements/features/playlistMenu/customMenu.ts). |
| Debug Wrapped captions | [wrapped-view.tsx](src/wrapped-view.tsx) starts the view. [wrapped-data.ts](src/wrapped-data.ts) parses stories. [wrapped-lyrics.ts](src/wrapped-lyrics.ts) prepares lyrics for `WrappedCaptions` in [track-lyrics.tsx](src/track-lyrics.tsx). |

## Plugin infrastructure

- **Startup.** [Launcher](loader/lyssna-lyrics.mjs) loads [entrypoint](loader/entrypoint.mjs), which calls the default export of [plugin.tsx](src/plugin.tsx). Follow `startPlugin` for mounting and teardown. [watchHostLayout](src/host-layout.ts) tracks changes to Spotify controls and panels. [host.ts](src/host.ts) adapts Spotify APIs. [Vite](vite.config.ts) maps React and JSX to the host.
- **Settings.** Start at [settings-panel.tsx](src/settings-panel.tsx) and [settings.ts](src/settings.ts). Check [badges](src/settings-badges.ts), [reset](src/settings-reset.ts), [transfer](src/settings-transfer.ts), [cloud preference filtering](src/cloud-preferences.ts) and [cloud synchronization](src/cloud-settings.ts) when a preference changes.
- See [runtime subsets](vendor/README.md) for library updates and [performance measurements](PERFORMANCE.md) for comparisons.
- **Bundle size.** [compress-text.mjs](scripts/compress-text.mjs) packs icon shapes, the emoji dictionary and large inline styles together after Vite resolves URLs. [inline-assets.mjs](scripts/inline-assets.mjs) minifies standalone scripts and packs larger workers and the transliteration fallback. [inline-assets.ts](src/inline-assets.ts) unpacks them in Spotify. Check the versioned file in `dist/builds` for the size including licenses.
- **Styling.** [plugin.tsx](src/plugin.tsx) imports [lyrics CSS](src/lyssna/lyrics.css), [settings CSS](src/lyssna/settings.css), [review CSS](src/creator/review.css) and [view CSS](src/view.css). CreatorSession loads [editor CSS](src/creator/ttml-creator.css). Check the owning shadow root and stylesheet order.
- **Diagnostics.** [diagnostics.ts](src/diagnostics.ts) collects events. [diagnostic-environment.ts](src/diagnostic-environment.ts) reads host information. Find a producer by searching for the event string.
- **Builds.** [package.json](package.json) lists build targets. [build.mjs](scripts/build.mjs) handles packaging and channel output. [build-beatsaber.mjs](scripts/build-beatsaber.mjs) has a separate entry point.
- **Desktop imports.** [sync-app.mjs](scripts/sync-app.mjs) previews three-way merges using the [revision marker](src/lyssna/UPSTREAM). Follow the [import steps](README.md#desktop-sync) to review and apply changes.
