# Lyssna Lyrics parity plan

Compare Spotify plugin 1.9.0 (`master` at `95e35184`) with [Lyssna desktop](https://github.com/LyssnaHQ/lyssna-app/tree/9d07c908) (`main` at `9d07c908`). Both repos pulled. The app advanced 485 commits from the local checkout. The plugin's `src/lyssna/UPSTREAM` points further back to `1a96c0f0`. Many changes since then already landed independently.

**Implementation pass complete.** Use [the Spotify checklist](../testing.md) for manual verification. Checked items below are source changes or decisions. Open checks cover behavior that still needs a running Spotify client.

The plugin keeps its review panel mounted while editing, already has a 1.5-second analysis fallback, and already animates readings with the lyrics. Queue warming covers two upcoming tracks through Lyssna. Third-party fallbacks wait for playback. Recording, artwork, Wrapped and playlist matching keep their Spotify implementations.

- **Fix** means the implementations differ in a way that can cause a bug.
- **Add** means the app has a feature or interaction missing here.
- **Check** means related code already exists or the outcome depends on Spotify. Reproduce before changing it.
- **Decide** means a product choice. Keep the current behavior until we choose.

Paths on the left refer to lyssna-app, paths on the right to this repo. Commit IDs within sections refer to the app.

## 1. Protect drafts and singer assignments

`frontend/ttml-saves.ts`, `pack-text.ts`, `ttml-creator.tsx`, `ttml-creator-model.ts` -> `src/creator/` files with the same names, plus `review-draft-storage.ts`.

- [x] **Implemented** silent save failures (`6cd1f5fc`). Plugin `writeStorage` now returns success or failure. Return the actual result, retry with compact storage and warn if the edit survives only in memory. Keep the last readable copy and support old drafts.
- [ ] **Check** recovery after a full store, rapid song switch and reload. Reopen the latest timings, singers, colors, readings, credits and unsent review corrections under the right song and revision.
- [x] **Implemented** multi-section singer changes (`0f159bf3`). Plugin `voiceGroup` passes the entire selection to `setLineVoice`. Skip lines whose section lacks the chosen singer. Check both menus, reversed singer order, the first singer and undo.
- [ ] **Check** a background line with a different singer from its lead. Insert a heading, replace a singer, export TTML, reopen it and compare the submitted preview. Keep word overrides attached to the right voice.
- [ ] **Check** repeated lines, moved sections and edited punctuation. Preserve timings and readings on unchanged units. A split should divide the original interval without moving neighbors.

## 2. Creator timing and editing

`frontend/seed-lyrics.ts`, `creator-automations.ts`, `ttml-creator.*`, `format-check.ts` -> `src/creator/current-lyrics.ts`, `automations.ts`, `ttml-creator.*`, `format-review.tsx`, `src/word-sync.ts`.

- [x] **Implemented** the independent **Estimate word times** automation (`a47f5fc9`). Start new line-synced drafts with editable estimates even when playback estimates are off. Keep source order, honor real word times and leave plain lyrics alone.
- [ ] **Check** late song analysis. The app waits up to 1.5 seconds before falling back. Once a draft opens, late results must leave edits and restored drafts untouched.
- [x] **Implemented** the hover behavior from `f173f5d1`. Hide **Type word here** on a playing row when the pointer is elsewhere. Keep it for blank rows, typing, focus and touch. Prevent the line selector from wrapping onto a row by itself.
- [ ] **Check** keyboard focus with the Genius card, shortcuts and dialogs open. Space and timing keys should work in the editor and leave text inputs alone. Keep Split near the top and comments last.
- [ ] **Check** Auto fetch on untouched versus edited drafts, headings without singers, plain pasted headings and already split words. Avoid applying automation twice.
- [ ] **Check** Fix all and individual fixes for lowercase songs, disputed words, joined words, timed spaces and dash corrections. Recheck should agree with the preview and preserve unrelated timings.
- [ ] **Check** selection across sections, drag to reorder, insert before/after and last-line deletion. Verify undo restores both text and cursor.

## 3. Review, claims and clipboard

`frontend/review-*.ts*`, `review-panel.css`, `submission-head.tsx`, `wanted-songs.tsx` -> `src/creator/review-*`, `use-review-track.ts`, `src/sync-queue.tsx`, `src/clipboard-section.tsx`.

- [ ] **Check** claim lifetime (`cd9b7c77`). Open a playable review, enter Creator and return. Keep the same claim through editing. Release on actual exit. Handle takeover, expiry and unplayable recordings clearly.
- [ ] **Check** a missing Spotify ID, alternate release and local-only match. Resolve a playable recording before claiming and discard results from a previously selected review.
- [ ] **Check** approval and rejection while a preview is loaded. Clear temporary lyrics, refresh the approved version and keep ordinary drafts separate. Hide regular Submit during review.
- [ ] **Check** the compact action grid (`87873ba2`), song beside Back (`72668284`) and one-row claim box (`cc22b556`). At narrow widths, wrap quality and reason choices without clipping actions. Keep the plugin clipboard layout and leave tabs out.
- [ ] **Check** Your Syncs across reloads. Restore the right open submission, older pages, ignored items, reviewer follow-ups and wanted songs. Switch accounts and acting identities without carrying over the previous user's selection.
- [ ] **Check** version comparison, restoring selected lines, source and grade, timestamp links for repeated quotes, replies, emoji, profile links and read counts after marking one or all notifications read.

## 4. Submit and credit preview

`frontend/submit-check.*`, `credit-breakdown.ts`, `ttml-submission.ts` -> `src/creator/submit-check.tsx`, `credit-preview.tsx`, `credit-breakdown.ts`, `src/lyssna-submission.ts`.

- [ ] **Check** the latest compact change summary and credit explanation (`73bd4ec1`). Show what changed, why the estimate changed and when it is unavailable. Separate syllable splits from extra splits.
- [ ] **Check** first-upload terms, cancelling and reopening, updating your own open submission, limits and retry messages. Preserve the draft after failure and prevent double submission.
- [ ] **Check** Spotify ID plus ISRC, clean or explicit choice and assistance attribution. Compare the preview with the outgoing metadata before submission.
- [ ] **Check** refresh after submit and approval with an older request still pending. The older response must never replace the newer sync or leave a stale draft badge.

## 5. Languages, direction and readings

`frontend/text-direction.ts`, `ttml-creator-model.ts`, `translations.ts`, `crates/lyric-romanize` -> `src/ttml-import.ts`, `src/creator/ttml-creator-model.ts`, `src/lyssna/`, `crates/lyric-romanize`.

- [x] **Implemented** direction across TTML import and export. The editor and renderer now use a shared script count. Carry `tts:direction` through the model and export. Compare the app's majority-script fallback and Latin-only exception.
- [ ] **Check** Arabic joining across timed pieces, mixed-script punctuation, duet sides, waiting dots, readings and right-to-left sweeps in Highlighter and Space Gravity. Verify both editor and playback.
- [x] **Implemented** the app's Hebrew romanization support (`bb0a175d`) to the plugin's romanization build. Preserve Japanese handling and supplied readings.
- [x] **Implemented** independent control over automatic translation. Keep supplied translations visible when online translation is off. Respect imported and Creator text boundaries.
- [x] **Implemented** Creator's automatic English translation alongside the existing Genius fill action. Keep existing translations, skip English lines and support clearing only selected lines.
- [ ] **Check** readings under words versus replacing words, split readings, and translation movement when lines rewrap (`3f556590`). Keep the active line anchored.

## 6. Sources, file parsing and caching

`src/lyric_sources.rs`, `lyric_parse.rs`, `lyric_answers.rs`, `lyrics.rs`, `crates/lyric-engine/src/formats.rs` -> `src/lyric-sources.ts`, `remote-lyrics.ts`, `local-lyrics.ts`, `lrc.ts`, `ttml-import.ts`, `creator/ttml-formats.ts`.

- [ ] **Check** source ranking (`0026962f`). Plugin `timingRank` already exists. Compare real word timing, line timing, estimates, plain lyrics and instrumentals. Preserve explicit song choices and configured order on ties, even when responses arrive out of order.
- [ ] **Check** Apple Music versus community switching (`023e9d75`). Verify both preferences, one provider disabled, one version unavailable and a temporary failure. Keep source and contributor credits paired with the displayed version.
- [ ] **Check** pending submissions, local TTML and approved replacements. Confirm per-song clearing removes only that song's cached lyrics. Surface unreadable files and keep recoverable originals.
- [ ] **Check** plain-second timestamps, untimed and mixed files, overlapping duet parts, individually timed whitespace, punctuation and the final word. Compare imported, displayed and exported text.
- [ ] **Check** queue prefetch where Spotify exposes upcoming songs. Avoid duplicate requests, respect provider backoff and ignore obsolete responses after a skip. A confirmed miss should clear stale lyrics without implying an outage.

## 7. Lyrics view, motion and credits

`frontend/components.tsx`, `styles.css`, `lyric-animator.ts`, `crates/lyric-engine/src/{motion,gravity,view,voice_colors}.rs` -> `src/lyssna/renderer.tsx`, `lyrics.css`, `voice-colors.ts`, `src/credits.tsx`, `crates/lyric-engine`.

- [ ] **Check** one singer stays white unless explicitly colored (`8fc5b54d`). Exercise repeated and missing section headings, combined voices and overlapping singers. Keep background vocal styling distinct.
- [x] **Implemented** provider-supplied contributor names (`113605d3`). Removed Discord lookups and credit overrides. Keep provider avatars and profile links.
- [ ] **Check** short songs, long writer lists and untimed lyrics. Keep credits reachable at narrow widths, avoid inappropriate hover effects and preserve the user's footer choice.
- [ ] **Check** return from Creator, seek backward, resize, pause and resume. Keep active words lit through the last sung syllable, avoid mid-word wraps and prevent scroll jumps or settling flicker.
- [ ] **Check** Highlighter, Space Gravity, Bouncy, rainbow and sentence case with estimated words, held notes, reduced motion and disabled glow. Compare fullscreen, popout and Spotify's narrow pane.
- [ ] **Check** Canvas fallback, frozen frames, animated covers, background brightness, blur and frame limits. Confirm hidden windows stop expensive work and resume cleanly.

## 8. Spectrogram, timing tools and audio

`frontend/ttml-spectrogram.tsx`, `spectrum-view.ts`, `tap-calibration.ts`, `src/beat.rs`, `waveform.rs` -> `src/creator/ttml-spectrogram.tsx`, `spectrum-display.ts`, `ttml-offset-calibration.tsx`, `beat-*.ts`, `recording-*.ts`.

- [ ] **Check** stacked overlapping singers and simultaneous highlights. Select, merge and edit on the spectrogram, then switch between Word and Line without changing existing word boundaries.
- [ ] **Check** centered playhead, paused scrubbing, zoom, voice view, logarithmic scales, gain, resizing, remembered views and full-song PNG export. Look for stale tiles after switching tracks.
- [ ] **Check** tempo detection, manual BPM, tap offset outliers, metronome and slow playback. Late analysis should preserve manual edits. Seeking backward and reaching song end should leave playback in the expected state.
- [ ] **Check** loaded-file level and clipping, waveform alignment and cancellation. Keep the plugin's V4 capture, gap recovery and recording ownership rules. Desktop's native capture is a different audio path.

## 9. Account, connectivity and playlists

`src/connection_check.rs`, `api_backoff.rs`, `frontend/connection-pill.tsx`, `lyssna-playlists.ts`, `recording-match.tsx` -> `src/connection-status.tsx`, `lyssna-api.ts`, `submission-playlist.tsx`, `creator/playlist-recordings.ts`.

- [x] **Implemented** slow connection checks. Desktop gives probes four seconds and caps the check at five. Plugin probes now use the shorter limits. Bound the whole check, avoid overlapping polls and distinguish offline, server down, busy and no lyrics.
- [ ] **Check** login expiry, account creation links, claim permissions, acting identity, reconnect and delayed notifications. Keep cached data scoped to the effective account.
- [ ] **Check** submission playlist order and exact submitted Spotify IDs. Prefer a playable alternate only when the exact release is unavailable. Keep shared audio lookup by ISRC separate from playlist identity.
- [ ] **Check** recording progress after playlist autosync, reorder and virtualized row reuse. Equivalent releases should show shared progress immediately without leaving the playlist.
- [ ] **Check** playlist covers, folder preferences, unavailable tracks, ISRC copy and local recording confirmation within Spotify's existing menus.

## 10. Settings, shortcuts and updates

`frontend/settings-window.tsx`, `settings-transfer.ts`, `settings-reset.ts`, `quick-effects.tsx`, `release-notes.tsx` -> `src/settings*.ts*`, `cloud-preferences.ts`, `quick-effects.tsx`, `release-notices.tsx`.

- [ ] **Check** multi-word settings search, disabled dependencies, reset scope, numeric entry and keyboard navigation. New settings need stable badge keys, parent badges and reset defaults.
- [ ] **Check** round-trip settings transfer in both directions. Preserve foreign pins, unknown preferences and backups. Confirm cloud sync keeps device-only settings local.
- [ ] **Check** pinned toolbar pickers, shortcut counts and reset behavior after restart. Verify settings changes propagate to the open lyrics view and Creator.
- [ ] **Check** first-run welcome, formatted update notes, unread badges and links. Keep Stable startup independent of the hosted testing channels.

## 11. Wrapped and optional surfaces

`frontend/Wrapped*.tsx`, `wrapped-session.ts`, `whats-new-*.tsx`, `seasonal-effects.tsx` -> `src/wrapped-*`, `whats-new-*`, `seasonal-effects.tsx`.

- [ ] **Check** resume after closing a story, mute and skip controls, artist and album navigation, Listening Place, closing page and small windows. Restore Spotify playback after exit or playback failure.
- [ ] **Check** story lyrics, quiz state, share cards, artist video fallback and export sizing. Keep story state tied to the correct user and year.
- [ ] **Check** What's New counts, complete release lists and read state. Keep Spotify release notices distinct from Lyssna review notifications.
- [ ] **Check** seasonal effect timing, saved configuration when offline, reduced motion and cleanup on track changes. Keep private announcements out of public notes.

## Already present in plugin 1.9.0

These are source matches. The open checks above cover edge cases.

- [x] Predictive word after pause defaults off. Both apps default to the No Writers pinned footer.
- [x] Word and line singer menus, pinned shortcuts, first-upload terms, loading states and credit preview exist.
- [x] Source ranking, Apple Music preference, translation display modes and toolbar pickers exist.
- [x] Review quotes, version history, read controls, Jump and Reviews to Check exist.

## Scope and completion

Desktop's Tauri shell, updater, native playback, Soloist, offline downloads, YouTube Music playback, web deployment and standalone library pages stay outside this plan. Use their shared lyric behavior where useful. Keep Spotify's controls, clipboard, cloud sync, recording pipeline and release channels. Leave desktop tabs out.

For each section, record what changed, what already matched and any deliberate differences. Use the plugin's output build for implementation changes and verify the listed interactions in Spotify. Preserve the TypeScript equivalents of desktop Rust features where they already work. Update the comparison baseline only after reviewing remaining differences.
