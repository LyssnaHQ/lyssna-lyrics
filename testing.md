# Lyssna Lyrics Canary testing checklist

Start on Canary in Spotify. Record the plugin version, Spotify version and OS. Use a disposable draft and keep a TTML export of any work you care about. For a failure, note the section number, track link, time, expected result and what happened. Attach diagnostics after reproducing.

## First pass

- [ ] **Credits** Open lyrics with a named contributor and no avatar. The supplied name stays stable, links still work and no Discord lookup request fires. Check another contributor with a supplied avatar.
- [ ] **Draft** Time two lines, change a word and immediately skip away. Go back and reload Spotify. Text, timing, singer, reading and save time should agree.
- [ ] **Singers** Select lines across sections with overlapping singer lists. Assign a singer available in only one section. Only eligible lines change. Repeat with selected words and undo.
- [ ] **Timing** Start an empty draft from line-synced lyrics with Auto fetch enabled. Toggle **Estimate word times** under Creator Automation and compare fresh drafts. On gives editable word times. Off keeps line timing. Neither changes saved work.
- [ ] **Language** Turn on Show translations, turn off Auto translate and open a song with some supplied translations. Only supplied translations appear. No new automatic translation requests should start.
- [ ] **Review** Open a playable pending review, enter Creator and return. The claim stays yours until release or exit. Use an authorized review only.
- [ ] **Recording** Play a song with existing saved audio. Open another release with the same ISRC. Its progress should appear without recording again.

## 1. Draft recovery and singers

- [ ] Reopen an older draft. Split a timed word into three pieces. The pieces cover the original interval without moving the next word. Repeat on a line that appears twice.
- [ ] On a storage-constrained test profile, save a large draft. If compression succeeds, reopen after reload. If it fails, expect **Save failed**. Switch songs and return before reloading, free space, press Ctrl+S and then reopen. Keep an export before trying this.
- [ ] Give lead and backing vocals different singers. Move the section, change the lead and export. Reimport the file and inspect the submission preview. Background and word overrides should survive.
- [ ] Restore an older version. Verify metadata and edits belong to the selected song. Open a saved review correction and check the submission revision.

## 2. Creator interaction

- [ ] Play through a long wrapped line. **Type word here** appears on hover, blank lines and focused inputs. Move away while typing. Text and focus remain. No empty selector row appears.
- [ ] Open a line-synced song with slow analysis and type immediately. Late results must leave edits alone. Try a real word sync and untimed text too.
- [ ] Paste repeated headings, partly split lyrics, timed spaces and lowercase lines. Run Auto fetch twice, Fix all and Recheck. Verify spacing, capitalization, dash handling and timings.
- [ ] Check Split and comment menu order. Try shortcuts beside Genius, in a text box and inside a dialog. Drag a section, insert a line, delete the final line and undo.

## 3. Review and clipboard

- [ ] Try a missing Spotify ID with a playable equivalent, then an unavailable song. An unavailable song must stay unclaimed. Switch quickly between submissions and watch for stale covers and controls.
- [ ] Resize the sidebar from wide to narrow. Inspect Back, track title, claim controls, version selector, quality, reject reasons and action buttons. Confirm takeover still takes two clicks.
- [ ] Compare versions, restore a line, quote repeated words, follow timestamps and reply. Check notifications individually and with **Mark all as read**.
- [ ] Reopen Your Syncs, ignored items and reviewer follow-ups. Change accounts if available and confirm previous account details stay hidden.

## 4. Submission

- [ ] Compare an unchanged draft and an edit. Changes and counts share a row where space permits. Expand line differences and credit details. Check split credit, estimated share and unavailable estimates.
- [ ] Cancel and reopen. Check first-upload terms on an eligible account, clean or explicit choice, pending edit handling and a failed request retaining the draft.
- [ ] On a real intended submission, verify the exact track, refreshed lyrics and credits. A delayed old response should never replace the new sync. Finish an authorized review and check temporary previews clear.

## 5. Languages

- [ ] Open mixed Arabic or Hebrew and Latin lyrics. Check duet sides, Flip duet, syllable joining, countdown dots, Highlighter and Space Gravity. Export and reimport explicit line directions including a backing line.
- [ ] Enable romanization on Hebrew and Japanese songs. Check supplied readings stay intact. Switch between Inline and Replace, resize and seek.
- [ ] In Creator, pin **Auto translate**. Cancel once, then accept on suitable text. Verify blank English translations fill where available. Edit a line during lookup. Existing translations and new edits survive. Clear only selected translations and undo.

## 6. Sources and files

- [ ] Compare Apple Music and community sync preferences. Try disabling one source and setting an explicit song override. Verify the selected version and credits match.
- [ ] Import untimed lyrics, plain-second TTML, overlapping vocals and a timed space. Check the last word, export order and errors for malformed files. Clear only the playing song's cache.
- [ ] Queue three songs and play through the last ten seconds. Skip, reorder and repeat. Check that upcoming lyrics load for the right tracks and a missing song never looks like an outage.

## 7. Playback and effects

- [ ] Check a solo singer, a colored duet and short lyrics with long credits. Verify white solo defaults, explicit colors, pinned footer and readable wrapping.
- [ ] Seek back, pause, resize and leave Creator. The current lyric stays anchored. Try reduced motion, rainbow, Bouncy, Canvas fallback, popout and fullscreen.

## 8. Audio and spectrogram

- [ ] Check overlapping singers and simultaneous words. Drag timing edges, switch Word and Line, scrub while paused, change zoom and pitch scale, switch tracks and export a PNG.
- [ ] Check manual BPM, tap offset, slow playback and the last seconds of a song. Verify saved audio and gap recovery after reopening.

## 9. Connectivity and playlists

- [ ] Check online, offline and reconnect status. Under poor connectivity, the panel should finish checking in about five seconds. Check that a server outage and being offline look distinct.
- [ ] Sync a submissions playlist with two releases of one recording. Verify exact submitted IDs and order, then scroll and reorder. Progress should remain visible after autosync without leaving the playlist.

## 10. Settings

- [ ] Search for new options. Check badges, pin and unpin Translate, restart, sync settings and round-trip a settings export. Confirm defaults on a spare profile.
- [ ] Check update notes and account links. Verify first-run notices appear only where applicable.

## 11. Optional surfaces

- [ ] When available, suspend and resume Wrapped, mute, navigate stories, open an artist clip and close. Check that normal Spotify playback returns.
- [ ] Check What's New counts, unread state and links. Verify effect cleanup on track changes and reduced motion.
