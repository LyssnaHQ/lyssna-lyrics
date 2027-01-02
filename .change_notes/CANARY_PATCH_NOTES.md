# Lyssna Lyrics patch notes

## v2.0.0-fdbe8cf4

### 🛠️ Fixes

- **TTML Creator** repeats a short rewind to confirm a promising recording repair before trying a longer rewind.
- Recording keeps audio needed to check nearby gaps while an earlier repair waits for more sound.

## v2.0.0-f86fd137

### 🛠️ Fixes

- **TTML Creator** checks nearby recording gaps together on the first rewind and reuses a successful seek for confirmation. Failed long searches can retry from a different position.
- Recording keeps a matching repair request when Spotify switches songs.
- **Diagnostics** now keep more Creator history and report seek timing, audio delays, storage writes and the time spent logging.

## v2.0.0-136868ab

### 🛠️ Fixes

- **TTML Creator** checks short gaps in the first second of a song more thoroughly on the first rewind. Two replays can now confirm the same repair even when one starts slightly earlier, reducing repeat seeks.

## v2.0.0-f652e245

### 🛠️ Fixes

- **TTML Creator** can now repair intro gaps when a rewind starts with silence but the audio matches farther along. Automatic retries and **Skip to missing** can start slightly later if that silence keeps blocking the repair.

## v2.0.0-e28d787a

### 🛠️ Fixes

- **TTML Creator** now looks for a matching section after playback settles when repairing gaps near the start of a song.
- Recording retries keep nearby gaps together and allow one more confirmation when the first match comes on the last attempt, within the existing limit per song.
- Recording diagnostics now report gaps that remain after a repair and show where replays disagree.

## v2.0.0-506748ca

### 🎤 Lyrics

- Sign in to Lyssna and right-click a word with **Interactive menu in lyrics** enabled. **Suggest a split...** now sends your suggestion directly to moderators. Approved splits arrive with the shared dictionary.

## v2.0.0-5fec8d5f

### 🛠️ Fixes

- **TTML Creator** can now keep more saved audio around a recording gap when both stereo channels match. Two matching retries can confirm a repair even if another attempt disagrees in between.
- Recording requests smaller audio blocks on supported Spotify clients. Older clients keep their usual block size.

## v2.0.0-afd2c1be

### 🛠️ Fixes

- **TTML Creator** now leaves confirmed guest credits out of Genius searches and skips automatic matches for unrelated mixes and medleys. Links chosen by users and reviewers still take priority.

## v2.0.0-245e3279

### 🛠️ Fixes

- **TTML Creator** now checks nearby recording gaps together during wider retries and gives each pass more time to verify the audio before rewinding again.

## v2.0.0-c0195bfe

### 🛠️ Fixes

- Recording retries no longer prepend preroll from the old playback position when rewinding to the start. That stale preroll could create a false signal-zero-signal seam near 30-40 ms in every retry take.

## v2.0.0-92dd1a0f

### 🛠️ Fixes

- **TTML Creator** now lets wider recovery group closely spaced recording gaps around a short saved section, such as two 8 ms gaps separated by 90 ms of audio. It verifies the outer shoulders and the saved section together instead of rejecting the small fragment on its own. Ordinary repair keeps its existing boundaries.

## v2.0.0-72ee9839

### 🛠️ Fixes

- Starting audio sharing while Spotify is paused now keeps your place and waits for **Play**. Use **Pause** to pause recording without ending the share.

## v2.0.0-1a824be3

### 🛠️ Fixes

- **TTML Creator** now keeps wider recovery active across replay restarts during a retry, so wide repairs actually run.
- Starting a recording now pauses playback during setup, returns to the position where recording started, then starts playback once capture is ready. Cancelling restores playback.

## v2.0.0-d9502fa1

### 🛠️ Fixes

- **TTML Creator** now applies wider recording recovery to the replay that starts after a retry seek. Edge replacements use stable boundaries, so slightly different retry captures can agree and recover sections that the ordinary retries missed.

## v2.0.0-e65b1c73

### 🛠️ Fixes

- **TTML Creator** now finishes wider recording recovery when a retry take also drops audio, and keeps unverified silent sections from replacing saved audio.

## v2.0.0-c7ea386a

### 🛠️ Fixes

- **TTML Creator** now retries a stubborn short recording gap with a wider section of the recording. It can replace audio from the start or end of a saved section when the opposite edge matches, and still requires two independent recordings to agree before existing audio is replaced.

## v2.0.0-92ca02b0

### ✍️ TTML Creator

- **Show preview** now opens your timed draft on the Lyrics page, even before you save it.
- Closing the editor now previews changes to section headings and singer assignments, including sections fetched from Genius.

## v2.0.0-fc3538f5

### 🛠️ Fixes

- **TTML Creator** now checks closer to short recording gaps and varies where retries start, helping recover missing audio near the start and end of songs.

## v2.0.0-59bda4fa

### ✨ Highlights

- Right-clicking a lyric to edit a split now opens the TTML Creator split editor.

## v2.0.0-6cc7fc68

### ✨ Highlights

- Enable **Interactive menu in lyrics** to copy lines, words or split suggestions. Moderators and admins can edit dictionary splits.
- Short endings fit on fewer lines. Stretched words stay together, while repeated sounds can wrap.
- The scroll-to-current button stays gray unless Liquid Glass is on.

## v2.0.0-e4f50c8a

### ✨ Highlights

- Admins can add capitalization exceptions for all songs in **Check formatting**.

## v2.0.0-493dc18f

### ✨ Highlights

- **TTML Creator** keeps the first letter lowercase when you change it from uppercase.

## v2.0.0-65589658

### ✨ Highlights

- Split suggestions now come only from the Lyssna dictionary. You can still split any word manually.

## v2.0.0-d97384c5

### ✨ Highlights

- In **TTML Creator**, **Join words & keep splits** now works on two or more adjacent words.

## v2.0.0-d7f93a95

### ✨ Highlights

- Finished lyrics no longer jump up after scrolling stops.

## v2.0.0-0102a71d

### ✨ Highlights

- Korean lyrics load their font earlier to prevent boxes on the first word.

## v2.0.0-e1b08e66

### ✨ Highlights

- Korean, Japanese, and Chinese lyrics now load missing characters automatically. No font installation needed.

## v2.0.0-1153dcb1

### ✨ Highlights

- Lyrics now match the full song length when **Spotify DJ** cuts a track short.

## v2.0.0-ba86fd1b

### ✨ Highlights

- The full-screen progress bar now hides while **DJ** speaks.

## v2.0.0-0013a6fd

### ✨ Highlights

- **Canvas** preloads the next song's video for smoother transitions.
- **Now Playing** slides more smoothly and keeps artwork and lyrics in place.

## v2.0.0-472b7250

### ✨ Highlights

- Only the current section can pin at the top. Other headings scroll past with the lyrics without briefly sticking.
- Pinned section headings and singer names stay sharp, even while moving. **Lyric text blur** still applies to headings in the scrolling lyrics.

## v2.0.0-026b23da

### ✨ Highlights

- On instrumental tracks with **Canvas** in full screen, the progress bar and playback controls stay centered. Volume sits below the bar on the left, with Like and DJ on the right.

### 🛠️ Fixes

- The music note beside the instrumental message now uses a built-in icon, so Linux no longer needs an emoji font for it.

## v2.0.0-c686b824

### ✨ Highlights

- Check the date and time used for the countdown under **Settings > Seasonal effects > Event time zone**. The clock updates as you choose a UTC offset.

### 🎤 Lyrics

- Section headings and singer names keep the same blur as they move between the lyrics and the top of the screen.

## v2.0.0-3ce6ee36

### ✨ Highlights

- If Spotify shows the wrong local time, choose your UTC offset under **Settings > Seasonal effects > Event time zone**. This changes seasonal effects on this device only.

### 🛠️ Fixes

- The **New Year countdown** rechecks the clock when you return to Spotify and recovers sooner after a connection failure. Older Spotify builds now use this winter's updated midnight times in Canada and Cuba.
- **Section headings and singer names** stay pinned in a separate Cinema window, including fullscreen. Pinned headings follow **Lyric text blur** and stay sharp while you scroll manually.

## v2.0.0-a676c9b0

### ✨ Highlights

- **Slide sidebars** is now on by default. Now Playing and other right sidebars slide in and out across Spotify. Change it under **Settings > Appearance > Interface**.
- Your saved preference stays unchanged. **Reduce motion** still turns off sidebar animations.

## v2.0.0-d0d119f2

### ✨ Highlights

- The **Lyssna Lyrics** plugin file is 78% smaller than in 1.9.2, down from 3.89 MB to 0.85 MB. Spotify can reuse cached fonts across updates.
- **Now Playing** opens more smoothly with **Slide sidebars**. The header, player controls, and right margin stay in place as the panel slides. Turn it on under **Settings > Appearance > Interface**.

### 🎤 Lyrics

- Animated artwork uses less GPU time when you open or close a sidebar.
- **Space Gravity** keeps floating words visible until their fade finishes.

### ✍️ TTML Creator

- Long drafts respond faster when you edit a line or play back word timings.
- Recording can recover missing audio at the start of a take, across pauses, and after repeated dropouts. Retries wait for Spotify to reach the requested position.

### 🛠️ Fixes

- Quickly clicking **Now Playing** again or pressing **Escape** during a slide no longer makes the panel jump back when Spotify changes its width.
- With **Disable Peek** on, the Now Playing button responds again when Spotify restores a missing or temporarily disabled control.

## v1.9.2

### Lyssna Lyrics 1.9.2 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Section headings and singer names** stay at the top of the lyrics page as you scroll. Overlapping vocals keep the previous heading visible until they end.
- Turn off **Lyric text blur** under **Effects > Lyric modes** to keep every line sharp, including in Space Gravity.
- Turn on **Slide sidebars** under **Settings > Appearance > Interface** to resize Spotify pages smoothly as Now Playing and other right sidebars slide in and out. It defaults to off and respects **Reduce motion**.
- **Snap when seeking** lets you choose whether Now Playing lyrics jump or glide to the new line.
- The **New Year countdown** appears on the artwork starting 24 hours before local midnight.

### ✍️ TTML Creator

- Spectrogram drags snap by default. Hold **Shift** to drag freely.
- Word timing shortcuts now work while **Fix lyrics from Genius** or **Sections from Genius** is open.

### 🛠️ Fixes

- The current lyric stays in place when opening or closing a sidebar changes how lines wrap.
- Fullscreen controls stay on screen and clear of the artwork during instrumentals. Song times hide with the controls, and the heart only appears over the cover.
- Fixed an HTTP 422 error that could stop **Cloud sync** after updating. **Auto translate** in Language settings stays local to each device.

## v1.9.2-3551cb76

### ✨ Highlights

- **Slide sidebars** now defaults to off. Saved preferences stay unchanged. Enable it under **Settings > Appearance > Interface**.
- When enabled, Now Playing slides fully offscreen so its edge no longer lingers while Spotify closes it.

## v1.9.2-f7a670a1

### 🛠️ Fixes

- With **Slide sidebars** enabled, lyrics and other Spotify pages resize as the right sidebar moves, filling the space throughout the animation.

## v1.9.2-efe415e6

### 🛠️ Fixes

- **Now Playing** and other docked sidebars slide out when closed. The resize handle moves with the panel in both directions.

## v1.9.2-217cd8c6

### ✨ Highlights

- **Now Playing** and other right sidebars slide in and out while lyrics are open. **Slide sidebars** is on by default under **Settings > Appearance > Interface**. Turn it off for instant transitions. **Reduce motion** also disables the slide.
- The current lyric stays in place as the lyrics page changes width, even when lines wrap differently.

## v1.9.1-58caf082

### ✨ Highlights

- On the lyrics page, **section headings and singers** stay at the top as you scroll. The heading fades when the next section takes over, including during countdowns and overlapping vocals.

### ✍️ TTML Creator

- Word timing shortcuts now work while **Fix lyrics from Genius** or **Sections from Genius** stays open.

## v1.9.1-f55390fb

### ✨ Highlights

- Turn off **Lyric text blur** under **Effects > Lyric modes** to keep inactive lines sharp, including in Space Gravity.
- Choose whether the **Now Playing** lyrics card snaps or glides after seeking.
- The **New Year countdown** now appears on the artwork starting 24 hours before local midnight.

### ✍️ TTML Creator

- Spectrogram drags now snap by default. Hold **Shift** to drag freely.

### 🛠️ Fixes

- Fullscreen controls stay on screen and clear of the cover during instrumentals. Song times hide with the controls, and the heart only appears over the cover.

## v1.9.1-5503288d

### 🛠️ Fixes

- Fixed an HTTP 422 error that could stop **Cloud sync** after updating. **Auto translate** in Language settings stays local to each device.

## v1.9.1

### Lyssna Lyrics 1.9.1 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- The plugin is **about half the size** of 1.9.0. Wrapped media tools and review spelling files now load when needed.
- **Auto translate** in TTML Creator fills missing English translations and keeps your existing ones. Right-click a line to clear translations for the selection.
- **Hebrew romanization** is now available. Right-to-left lyrics keep their direction through TTML import and export.

### 🎤 Lyrics

- Choose **Exit Fullscreen (Default)**, **Exit to Cinema** or **Exit Fully** under **Settings > Views > Full screen > Escape key function**. Escape respects your choice even with **Remember fullscreen state** on.
- **Canvas** gives long titles more room in windowed mode. Fullscreen playback controls fill the space beside the lyrics.
- Turn off **Auto translate** in Language settings to see only translations supplied with the lyrics.
- Lyssna can preload lyrics for the next two songs in your queue.

### ✍️ TTML Creator and reviews

- Choose whether to **Estimate word times** for line-synced drafts under **Creator Settings > Automation**.
- Green playback highlights are back in the editor and spectrogram. Songs with multiple singer colors keep those colors. Highlights update as you press timing keys.
- Creator retries draft saves when storage fills up. If you see **Save failed**, export your work before closing Spotify.
- **Calibrate Offset** is temporarily hidden. Your saved offset stays in place and you can still adjust it manually.
- **Submit** shows change counts beside the summary and explains your estimated credit.

### 🛠️ Fixes

- Recording uses less CPU and detects longer dropouts when Spotify is busy. **Auto-retry missing audio** retries nearby gaps separately and can match audio farther back.
- **Space Gravity** keeps the same Highlighter stroke as connecting lines appear and disappear.
- Assigning a singer across sections skips lines and words where that singer is unavailable.

## v1.9.0-4cbaf29b

### 🎤 Lyrics

- Choose **Exit Fullscreen (Default)**, **Exit to Cinema** or **Exit Fully** under **Settings > Views > Full screen > Escape key function**.
- Escape now respects your choice even with **Remember fullscreen state** enabled.

## v1.9.0-90e1e404

### 🎤 Lyrics

- **Canvas** gives long song titles more room in windowed mode and leaves a little more space between fullscreen controls and lyrics.
- The plugin download is smaller. Seasonal effects load when needed.

## v1.9.0-97440b58

### 🎤 Lyrics

- In fullscreen **Canvas**, the seek bar, playback buttons and volume slider now fill the space beside the lyrics. Hiding volume gives the buttons the full row.

## v1.9.0-28ac826f

### ✨ Highlights

- The plugin download is **41% smaller**. Wrapped media tools and review spelling files now load when needed.
- Lyssna downloads the latest syllable and capitalization dictionaries on first use and saves them for offline use.

### 🛠️ Fixes

- Long song titles have more room beside the fullscreen timer.

## v1.9.0-6d7aea3a

### ✍️ TTML Creator

- Press **Escape** to close **Split reading** in the active editor window, including the popout.

## v1.9.0-f7a5efa6

### ✍️ TTML Creator

- **Calibrate Offset** is temporarily hidden. You can still adjust **Offset** manually in milliseconds. Your saved value stays the same.

## v1.9.0-86970043

### ✍️ TTML Creator

- **Calibrate Offset** now checks your taps at two speeds. Both rounds must agree before you can apply a suggestion.
- If timing drifts, taps vary too much, or the adjustment would exceed 80 ms, Creator explains why it kept your current offset.

## v1.9.0-a3d8fd0f

### ✍️ TTML Creator

- **Calibrate Offset** now compares taps with the browser's audio output timestamps. It flags estimated latency and asks you to retry if playback timing shifts abruptly.

## v1.9.0-407a4e08

### ✍️ TTML Creator

- **Calibrate Offset** now tells you when your taps drift earlier or later during a run and asks you to retry before suggesting a fixed offset.

## v1.9.0-e8e9b323

### ✍️ TTML Creator

- **Calibrate Offset** matches taps to the nearest metronome click and filters out ambiguous or repeated taps.
- Review your suggested offset and tap consistency before saving. Choose **Try again** to repeat calibration or **Apply offset** to use it for future taps.

## v1.9.0-f3a4acfb

### ✍️ TTML Creator

- Green playback highlights are back in the editor and spectrogram. Songs with multiple singer colors keep their color highlights.

## v1.9.0-d3ef92e1

### 🛠️ Fixes

- **TTML Creator** refreshes the word highlight as you press a timing key, without waiting for the next playback update. Saved timings stay the same.

## v1.9.0-9acfa5fb

### 🛠️ Fixes

- **Auto-retry missing audio** can now match audio farther back when a damaged recording just before a gap prevents repair.
- **Space Gravity** keeps the same Highlighter stroke as connecting lines reach and leave a word.

## v1.9.0-35fbfaa0

### 🛠️ Fixes

- Recording uses less CPU on the audio thread and can catch longer dropouts when Spotify is busy.
- **Auto-retry missing audio** gives nearby gaps separate attempts and can retry each gap up to three times. Later attempts start farther back when possible to help match the audio.

## v1.9.0-338bb560

### ✨ Highlights

- TTML Creator retries draft saves when storage fills up. If you see **Save failed**, export your work before closing Spotify.
- In **Creator Settings > Automation**, choose whether to **Estimate word times** for line-synced drafts.
- Use **Auto translate** in Creator to fill missing English translations. Right-click a line to clear translations for the selection.

### 🎤 Lyrics

- Hebrew lyrics now support romanization. Right-to-left lyrics keep their direction through TTML import and export.
- Turn off **Auto translate** in Language settings to show only supplied translations.
- Credits use the names and avatars supplied with the lyrics. Upcoming lyrics can load for the next two songs.

### ✍️ Creator and reviews

- Changing singers across sections skips lines and words where that singer is unavailable.
- **Type word here** follows the pointer while keeping focused and empty inputs available.
- Review controls fit together more closely. Submit shows the change counts beside the summary and explains the estimated credit.
- Connection checks finish sooner and distinguish a server outage from going offline.

## v1.9.0

### Lyssna Lyrics 1.9.0 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- Turn on **Settings > Account > Sync settings** to sync lyric preferences, song offsets and Creator shortcuts across devices. Choose your cloud or device settings when you first connect.
- Open the **review clipboard** beside Spotify's bell to see your estimated queue positions, feedback and claims in one place. **Reviews to Check** puts reviewer follow-ups first.
- **V4 recording** reduces stutters and captures quiet openings and song endings more reliably.

### ✍️ TTML Creator

- Choose **Word** or **Line** in the Sync toolbar. Drag a line's edges in the spectrogram to adjust its timing, or drag the middle to move it. Switching modes keeps your word timings.
- Right-click a syllable to **Adjust split**, or select lines and choose **Move timing to playhead** to move them together.
- Editing one timed word into several pieces now divides its time between them. **Split all syllables** and **Auto fetch** with auto-split enabled also separate words that share one timing.
- When singers have different colors, lead words and highlights match them in the editor and spectrogram. Replace a singer in **Edit section** without retiming their part. Background vocals keep the assigned singer on export and submission.
- Pin toolbar buttons from the icon grid in **Settings > Shortcuts**. Each group shows how many buttons are visible.
- **Submit** opens a review window with formatting results, changes and a visual breakdown of estimated credit. First-time uploaders can read and accept the terms there.

### 📋 Clipboard and reviews

- Use **Jump** to reach **Your Syncs**, **Wanted** or another clipboard section. Lyssna remembers which sections you collapse.
- Click a notification's checkmark or choose **Mark all as read**. Pending reviews stay in place.
- Reviewers can compare **Original Lyrics**, copy words or lines, and check spelling in comments and replies. Lyssna checks that Spotify can play the song before claiming a review.

### 🎧 Recording and playlists

- Spotify releases with the same **ISRC** can share saved audio. Lyssna prefers a complete recording over a partial one.
- **Auto-retry missing audio** is on by default. If you'd rather fill gaps manually, turn it off in the recording meter.

### 🛠️ Fixes

- Approved edits appear sooner after submission, even if the previous sync comes back during refresh.
- TTML Creator keeps unchanged timings when you edit repeated lines and waits for the whole line to be timed before correcting dashes.
- Long lines wrap within the lyrics pane. Short lyrics and credits stay together.
- Reduced flicker when hovering over Canvas and Kawarp on macOS.

## v1.8.0-cb6e6645

### ✨ Highlights

- **Submit** in TTML Creator now opens a review window with the song, artists, changes and formatting results. Review your estimated credit with a visual breakdown of what counts and why.
- Before your first upload, read the terms and choose **Agree and submit** in the same window.
- Open **TTML Creator > Settings > Shortcuts** to pin buttons from an icon grid and see how many are visible in each group.

### 🔍 Reviewing

- **Wanted**, **Your Syncs** and submission details now show placeholder rows while loading.

## v1.8.0-2fec673a

### ✨ Highlights

- In **TTML Creator**, lead words and their highlights now follow singer colors in the editor and spectrogram, even when vocals overlap or a single word changes singers.
- Lead words use white when the song has fewer than two distinct singer colors. Background vocals keep their existing colors.

## v1.8.0-482ff643

### ✨ Highlights

- When you update an existing Lyssna sync, **Submit** now shows your approved edit while Spotify refreshes the lyrics. Lyssna retries automatically if the previous version comes back.
- With **Display uncurated lyrics** enabled, pending edits and resubmissions refresh too.

## v1.8.0-c9ff7f46

### ✨ Highlights

- **TTML Creator** now keeps the singer you chose for background vocals when you submit or export lyrics, including when individual words switch back to the lead singer.

## v1.8.0-a5e06c6f

### ✨ Highlights

- In **TTML Creator**, **Comment on line** and **Comment on word** now appear at the bottom of the right-click menu. **Split word** is back at the top for unsplit words.

## v1.8.0-f3fbafe0

### ✨ Highlights

- Use the checkmark beside any **Notification** to mark it as read, including replies and resubmissions. **Mark all as read** also covers older notifications and leaves pending reviews in place.

### 🛠️ Fixes

- **Progress** now refreshes in the open playlist after Lyssna syncs tracks, including when you sort by recording progress.
- A partial recording no longer hides a complete copy on another Spotify release with the same **ISRC**. Progress updates as matches come in.

## v1.8.0-1b9092c3

### ✨ Highlights

- **Lyssna Submissions** now prefers the Spotify release you submitted when its track ID is available. Use **Refresh** in **Account** to update an existing playlist.
- Spotify releases with the same **ISRC** can now share saved audio across playlist progress, Auto Record, TTML Creator and exports. Existing recordings stay in place.

## v1.8.0-e4728e5

### ✨ Highlights

- Reduced the plugin download size by keeping recording diagnostics out of the background tools for audio export and visualization.

## v1.8.0-87ea344

### ✨ Highlights

- **V4 recordings** now check where takes meet more closely. Conflicting audio stays marked as missing for another pass to help prevent stutters.
- **Skip to missing** and **Auto-retry missing audio** now start three seconds before the song ends for short missing endings. Longer gaps still get enough lead time to record the whole gap.
- **Auto-retry missing audio** can try up to three times near the end of a song. Other gaps still get two retries.

## v1.8.0-600204f

### ✨ Highlights

- In **TTML Creator**, deleting the opening words of a capitalized line now capitalizes the new first word. Lines that start lowercase stay lowercase.

## v1.8.0-7849b13

### ✨ Highlights

- **TTML Creator** now waits for the whole line to be timed before automatically changing dashes, so a hyphen between syllables won't look like the end of a line while you sync.

## v1.8.0-1ecfebd

### ✨ Highlights

- In **TTML Creator**, editing a timed word into multiple words or syllables now divides its timing evenly across the new pieces. **Replace all** uses each occurrence's own start and end.

## v1.8.0-8a77c4e

### ✨ Highlights

- In **TTML Creator**, **Auto fetch** with auto-split enabled and **Split all syllables** now separate words that share a single timing. The words divide that time evenly and keep the original start and end.

## v1.8.0-d1d93d6

### ✨ Highlights

- In **TTML Creator**, staff can now open **Shared dictionary** for English words with apostrophes. Straight and curly apostrophes use the same entry, and your lyrics keep their original punctuation.

## v1.8.0-9a6847d

### ✨ Highlights

- In **TTML Creator**, right-click the spectrogram to play from that spot at your chosen speed. Right-click a word to hear it at **1x** without changing your playback speed.

## v1.8.0-0a3b589

### ✨ Highlights

- **TTML Creator** section headings now show solo and shared vocals separately, in the same order and colors as **Edit section**. A singer listed in both parts appears twice.

## v1.8.0-c3fff19

### ✨ Highlights

- In **TTML Creator**, keep romanization on **Inline** or **Replace** while you merge words, adjust spacing, add words, or insert, paste and duplicate lines. You can undo and redo these changes. Turn romanization off to edit existing text.

### 🛠️ Fixes

- In **Edit section**, the colored **&** stays inline with singer names. Shared singer boxes move to the next row when they need more room.

## v1.8.0-9b50e6c

### ✨ Highlights

- In **TTML Creator**, **Done** keeps unchanged lyrics timed, including Korean and other scripts where several characters share one timing. Editing one repeated line also keeps the other occurrences in sync.
- When two singers have solo and shared parts, the Creator heading shows each name once in its solo color. The **&** uses their shared color. All three parts stay editable in **Edit section**.

## v1.8.0-95330a2

### ✨ Highlights

- Right-click a misspelled word in a review note, comment, or reply to pick a correction from Lyssna's offline US English dictionary. Hold **Shift** and right-click to open Spotify's usual menu.

## v1.8.0-9ffc234

### ✨ Highlights

- Right-click lyrics in a review preview and choose **Copy line** or **Copy word** to copy plain text without timestamps. All four menu actions now have icons.

## v1.8.0-b93be1b

### ✨ Highlights

- In a review preview, select **Original Lyrics** to compare the submission with the best sync from your enabled sources. The comparison skips pending submissions. Select it again to return to the review.

## v1.8.0-7d0ced1

### ✨ Highlights

- Short lyrics and credits now sit together in the vertical center of the lyrics pane, with or without **Pinned Lyrics Footer**.

## v1.8.0-ea43b94

### ✨ Highlights

- **TTML Creator** now lets you choose **Word** or **Line** in the Sync toolbar. New and mixed drafts start in Word mode. Line-only drafts and imports open in Line mode.
- Drag either edge of a line in the spectrogram to adjust its timing, or drag the middle to move the whole line. Hold **Shift** to snap.

### ✍️ TTML Creator

- In **Line** mode, use **F** to start, **G** to end the line and start the next, and **H** to end before a pause. The toolbar shows your custom keys if you changed them.
- Importing a line-synced TTML or LRC file preserves its line timing. Switching modes keeps existing word timestamps.

## v1.8.0-ebf52d4

### ✨ Highlights

- **Auto-retry missing audio** now seeks back to fill recording gaps in **Reviewer mode** without skipping to the next song.

## v1.8.0-9f41f02

### ✨ Highlights

- When all lyrics fit on screen, credits sit just below the last line, even with **Pinned Lyrics Footer** enabled. Longer songs keep your usual footer placement.

## v1.8.0-0489b62

### ✨ Highlights

- **Auto-retry missing audio** now defaults to on for recordings. Your saved choice stays in place.

### 🛠️ Fixes

- With **Include minor contributions** off, your **Submissions** playlist now requires at least 30% confirmed credit, even for pending edits. Refresh removes songs below the cutoff after relinking and keeps unrelated tracks you added yourself.
- Changing **Include minor contributions** refreshes your linked **Submissions** playlist immediately unless you chose **Manual only**.

## v1.8.0-dd40e6d

### ✨ Highlights

- Returning to **TTML Creator** from lyric preview keeps your **Auto fetch** results for the same draft. You can still click **Auto fetch** to run it again.

## v1.8.0-99ae7f8

### ✨ Highlights

- Fresh **V4 recordings** check buffered audio for a clear song start. This can recover quiet opening notes when Spotify's playback clock starts late.

### 🎙️ Recording

- V4 keeps the playback clock estimate when the opening is unclear. Existing recordings keep their timing.
- Diagnostic logs now show how Lyssna chose the start and how much silence it found at each end of the saved recording.

## v1.8.0-1f626f0

### ✨ Highlights

- Turn on **Auto-retry missing audio** in the recording meter or **Settings > Tools > Creator and recording**. Lyssna can seek back to fill V4 gaps while recording, even on repeat one. It starts off and remembers your choice on this device.

### 🎙️ Recording

- Automatic retries wait while you preview lyrics or tap timings. Lyssna tries up to twice per gap and leaves **Skip to missing** available for manual repairs.
- V4 buffers the opening while Spotify's playback clock settles to improve start timing.

## v1.8.0-4075891

### ✨ Highlights

- New **V4 recordings** account for audio processing delay as well as the shared stream's delay to improve start timing.
- Lyssna rechecks earlier V4 recordings as you open them. Use **Skip to missing** to revisit short dropouts or missing endings without starting over.

### 🎙️ Recording

- Recording catches more short dropouts and checks the audio on both sides during repair. A matching pause on a second pass can count as part of the song.
- A missing block at the end of a song now keeps progress below 100%.

## v1.8.0-1dd51a0

### ✨ Highlights

- **V4 recordings** keep the level of the shared Spotify audio and save 24-bit PCM. This uses more disk space than compressed recordings.
- Green circles show V4 progress. Yellow shows older recordings, which stay playable until V4 reaches 100%.

### 🎙️ Recording

- Recording buffers the start of a song and estimates audio delay to keep the opening in sync. **Skip to missing** lets you revisit suspected dropouts.
- **Auto Record** now looks for complete V4 recordings when skipping songs.

### ✍️ TTML Creator

- **Next** and **End** stay on primary vocals or background vocals as you time each part. Select a word in the other part to switch.

## v1.8.0-fb19fee

### ✨ Highlights

- After Lyssna has switched Spotify's recording output, a reminder lets you **Keep current output** or **Switch to system default** if Spotify is still using a specific device. The reminder waits until recording ends.

## v1.8.0-bda83b9

### 🛠️ Fixes

- **Repeat One** stays active during lyrics preview, including when comparing the original lyrics. Playlist auto-recording waits until preview closes before advancing songs.

## v1.8.0-32efacc

### 🛠️ Fixes

- Long singer groups wrap inside **Edit section**, keeping the dropdown and remove button visible. Group labels use commas and a final "&".

## v1.8.0-5a0e65e

### 🛠️ Fixes

- Section headings in **TTML Creator** and playback now separate artists with commas and use "&" only before the last name.

## v1.8.0-b1f3966

### ✨ Highlights

- In **TTML Creator**, click a singer's name in **Edit section** and choose a replacement from the dropdown. Their lines and words switch to the new singer without changing the timing.

## v1.8.0-d1c9f8e

### ✨ Highlights

- Right-click any syllable in **TTML Creator** and choose **Adjust split**. Moving split points keeps existing timings. Adding or removing pieces redistributes timing within the affected span.
- Paste a chorus, position the playhead, then right-click the selected lines and choose **Move timing to playhead**. The lines move together with their original spacing.

### 🛠️ Fixes

- Split words follow their own reading direction in mixed-language lines. You can also switch the display direction in the split dialog.
- Static lyrics start higher in Now Playing and the main lyrics view. The lyrics pane no longer shows a white focus border or selects text during playback.
- Apple Music appears in contributor credits at 50% overall share or higher, with a shorter label.

## v1.8.0-95735cb

### 🛠️ Fixes

- Contributor avatars refresh when you open Lyssna lyrics or return to Spotify, even when the lyrics are cached.

## v1.8.0-27eaccc

### 🛠️ Fixes

- Section headings keep their capitalization in playback, **TTML Creator**, reviews, and exports even when all lyrics are lowercase.

## v1.8.0-021e79c

### 🛠️ Fixes

- Lyrics without word timing now wrap at word boundaries. Long strings without spaces wrap when they would otherwise run off the screen.

## v1.8.0-1411c5c

### 🛠️ Fixes

- Lyrics now scroll vertically only. Horizontal trackpad swipes no longer move lyrics sideways or pause auto-follow.

## v1.8.0-b726c4f

### ✨ Highlights

- See every listed location celebrating midnight scattered around the full-screen **Happy New Year** greeting, with country flags.

## v1.8.0-e52d388

### 🛠️ Fixes

- The title and year and artist line now share a left edge beside the **New Year** countdown on Canvas.
- Locations stay directly below the time progress bar at every scale.

## v1.8.0-5ff1331

### ✨ Highlights

- On wide **Canvas** views, the song title, year, and artist now sit beside the New Year countdown.

## v1.8.0-28e2a80

### 🛠️ Fixes

- The **New Year** label and city timer now sit above the large countdown.

## v1.8.0-ee0896e

### ✨ Highlights

- Before your local midnight, a small timer beside **New Year 2027** shows how long the listed places have until midnight.

## v1.8.0-6a093d6

### 🛠️ Fixes

- The **New Year countdown** now checks for shorter names and reuses cities from earlier rows to fit up to three different flags whenever possible.

## v1.8.0-59faecf

### 🛠️ Fixes

- The **New Year countdown** shows each flag only once per row. Cities from the same country take turns every 5 seconds.

## v1.8.0-e2b6239

### ✨ Highlights

- Kaliningrad now appears in the **New Year countdown** at its local midnight.

## v1.8.0-3e80673

### ✨ Highlights

- The **New Year countdown** now rotates through 446 places worldwide, including Järvenpää and more locations in half-hour and quarter-hour time zones.

## v1.8.0-79e8e0a

### ✨ Highlights

- The **New Year countdown** now fits up to three places at a time based on your font and available space. The lineup has grown to 301 places, including 14 in Finland.

## v1.8.0-9a9fda4

### ✨ Highlights

- The **New Year countdown** shows up to two cities at a time without the extra timer. Finland's lineup now includes only Helsinki and Vaasa.

## v1.8.0-759fa79

### ✨ Highlights

- The **New Year countdown** now rotates city names every 5 seconds.

## v1.8.0-9b65983

### ✨ Highlights

- The **New Year countdown** now cycles through 222 places worldwide, including Helsinki and Vaasa. Places sharing the next midnight fade between one another every 15 seconds.
- The New Year label now sits centered below the clock.

## v1.8.0-819d9ba

### 🛠️ Fixes

- **Canvas** again arranges the title, artist, New Year clock and upcoming cities from shortest to widest.

## v1.8.0-65bf288

### 🛠️ Fixes

- The **New Year countdown** and midnight greeting give wide and italic digits more room so their edges stay visible.

## v1.8.0-790e0a0

### ✨ Highlights

- Follow midnight around the world with the Lyssna app's rolling countdown, city flags and timeline. The final ten seconds light up in your cover art's colors, followed by a New Year greeting and 12 seconds of multicolor fireworks.
- Hear the crowd count down and cheer. In **Seasonal effects**, adjust **New Year sound volume** or turn off **Lower music during the countdown** to keep your music at its usual volume.

## v1.8.0-78ee15a

### ✨ Highlights

- Turn on **Settings > Account > Sync settings** to check for existing cloud settings. Choose **Use cloud settings** to load them on this device or **Replace cloud with this device** to share your current preferences across connected devices. **Cancel** keeps both copies unchanged and leaves sync off.

## v1.8.0-d6ac43c

### 🛠️ Fixes

- If **Sync settings** showed a 403 error, go to **Settings > Account > Connect sync** and approve access with your current Lyssna account. You can stay signed in.

## v1.8.0-9d41e41

### ✨ Highlights

- **Sync settings** now picks up changes from other devices as they happen, including **AppleStyle** and **Bouncy**. Clearing your cloud settings keeps your local preferences intact.

### 🛠️ Fixes

- **Connection status** warms up the API connection when you open the panel and skips ping readings that include connection setup.

## v1.8.0-92ba955

### ✨ Highlights

- Turn on **Settings > Account > Sync settings** to share lyric preferences, song offsets, Creator shortcuts and spectrogram settings across devices. On first sync, cloud settings take priority and your local changes fill in missing preferences.
- Spotify checks for changes at startup. Choose **Sync now** to refresh anytime. Reopen Creator to load its updated preferences.

## v1.8.0-368301d

### 🛠️ Fixes

- **Submissions** playlists set to **On Upload** now refresh when Spotify starts, including after automatic linking. Pending uploads from another device can appear without waiting for a new approval.

## v1.8.0-2ec0502

### ✨ Highlights

- Your **Submissions** playlist now includes songs awaiting review or changes. Refresh to add existing submissions. With **On Upload**, new songs appear before approval.
- Pending edits keep a single copy of each song. Anyone who can view the playlist can see these tracks.

## v1.8.0-2083953

### 🛠️ Fixes

- On macOS, the lyrics toolbar uses a tint over **Kawarp** to reduce flicker when the controls appear.

## v1.8.0-47d737f

### ✨ Highlights

- Adjusted **Canvas** on macOS to reduce flicker when you first move the pointer over the video.

## v1.8.0-efeb349

### ✨ Highlights

- On a new device, Lyssna automatically connects your existing **Lyssna playlists** at startup when it finds one editable playlist you own with the matching name.
- If several playlists match, choose one in **Account** settings. Playlists you unlink on that device stay unlinked.

## v1.8.0-699d9fd

### ✨ Highlights

- **Synced lyrics** do less work while scrolling. The hidden scrollbar skips intermediate updates, and scrolling runs before word animation to reduce layout recalculations.

## v1.8.0-e2b2e3d

### ✨ Highlights

- On Mac, the blurred **Canvas** background updates up to 15 times per second and slows down when drawing gets expensive. The foreground video keeps its usual playback speed.

## v1.8.0-00cfba8

### ✨ Highlights

- **Changes Requested** now shows the newest requests first. Unread replies stay marked without moving older requests to the top.

## v1.8.0-7c884df

### ✨ Highlights

- **Your Pending Reviews** now uses Lyssna's queue estimates, including priority rotation and instrumental submissions.
- If a requested change holds your priority slot, later submissions show **Waiting on your changes**.

## v1.8.0-b5e4487

### ✨ Highlights

- **Your Syncs** now shows each song once, with its latest review status. Edits no longer inflate the song count.

## v1.8.0-7545217

### ✨ Highlights

- **Changes Requested** now appears below **Backlog** in the reviewer clipboard.

## v1.8.0-7be6595

### ✨ Highlights

- Reviewers can expand **Changes Requested** between **Priority** and **Backlog** to see which songs hold a submitter's priority slot. Unread replies appear first.

## v1.8.0-c0aa391

### ✨ Highlights

- The bell opens the custom **What's New** sidebar again, with Spotify releases, music and podcast filters, and a new release count. Lyssna notifications and reviews stay in the **clipboard**.

## v1.8.0-4e48b18

### ✨ Highlights

- **Notifications** and **My Claims** appear at the top of the clipboard, in that order. Each section disappears when you have no unread notifications or active claims left in it.

## v1.8.0-d7ea3c2

### ✨ Highlights

- **Wanted** has a new category menu and link bar that line up with the section heading. **Claim** and **Ask** stay beside the link field even in narrow sidebars.

## v1.8.0-ffcaf15

### ✨ Highlights

- Clipboard headings stay the same size when opened. **Wanted** and **Review History** now include refresh inside the heading.
- **Review History** filters use compact settings toggles that stack in narrow sidebars.

## v1.8.0-47d81b8

### ✨ Highlights

- Reviewers can see the pending count on the **clipboard** again, even before opening it. Your own submissions and ignored reviews are excluded.
- **Wanted** and **Review History** now have refresh buttons beside their headings. The link field and history filters have more room in narrow sidebars.

## v1.8.0-657e36f

### ✨ Highlights

- Spotify's bell opens **What's New** again. Sign in to Lyssna and open the **clipboard** for queues, notifications, your syncs, claims and Wanted.
- Use **Jump** to reach a section quickly. The clipboard remembers which sections you collapse.
- **Your Pending Reviews** shows estimated positions using priority rotation. Public queue estimates also use submission times because other submitters are anonymous.

### 🔍 Reviewing

- **Reviews to Check** puts your follow-ups first. **Priority**, **Backlog** and **Review History** share the same scrolling list.
- The clipboard badge counts items needing your attention. The queue updates while open, and older review history loads as you scroll.

## v1.8.0-c341369

### ✨ Highlights

- **Reviews to Check** now shows only submissions you currently claim or have already commented on, edited, or reviewed. Untouched submissions stay in **Public Queue**.

## v1.8.0-c445d8e

### ✨ Highlights

- Open the **queue clock** to scroll through **Your Pending Reviews**, **Reviews to Check** for reviewers, and the **Public Queue**. Each submission appears once.
- Your submissions show their position by wait time, oldest first. Reviewers can open available reviews directly from the list.

## v1.8.0-05d2629

### ✨ Highlights

- Lyrics credits now show multiple reviewers' profile pictures within the five-avatar limit. Each person appears once.

## v1.8.0-6bc3893

### ✨ Highlights

- Hovering over the selected review decision now darkens its color and keeps the label readable.

## v1.8.0-4c9e496

### ✨ Highlights

- **Reviews** now fits narrow Spotify sidebars. Long titles get two lines, notices are easier to read, and all three decision options stay together.

## v1.8.0-4511788

### ✨ Highlights

- **Reviews** can now find songs on Spotify using the recording's ISRC when a submission has no Spotify link. The panel shows the verified code and leaves the review unclaimed if no match is confirmed.

## v1.8.0-abf4c4d

### ✨ Highlights

- Reuse your Spotify playlists on another device. In **Account > Playlist**, select a playlist type and choose **Link & sync** when Lyssna finds a matching name, or paste your playlist URL or ID.
- Each device keeps its own order, filters and refresh schedule. Use the same order and filters on each device for consistent updates.

## v1.8.0-35ae2c6

### ✨ Highlights

- Seasonal effects now use saved dates when Lyssna is unreachable.
- The **Connection** panel now shows which Lyssna API server answered.

## v1.8.0-900fc56

### ✨ Highlights

- Fixed **Done** in TTML Creator's text editor doing nothing when a single timed word contained a space or `|`. Those words now stay whole and keep their timing.
- **Done** also works when another extension interferes with syllable splitting, and shows an error if your lyrics can't be applied.

## v1.8.0-f6fc03b

### ✨ Highlights

- Opening a submission now claims the review only after Spotify confirms you can play the song. Blocked songs stay available to other reviewers.

## v1.8.0-bc81c14

### ✨ Highlights

- **Reviews** now shows a warning above **Play song** when Spotify blocks playback, including when a recording is unavailable in your region.

## v1.8.0-b9599cb

### ✨ Highlights

- **Snowfall** now stays visible alongside other seasonal effects and updates when the current song's winter status changes.

## v1.8.0-92a3cec

### ✨ Highlights

- Fixed uneven spacing around the microphone icon.

## v1.8.0-eb0f15b

### ✨ Highlights

- The **queue clock** appears to the right of the bell only while you're signed in to Lyssna.

## v1.8.0-34c87ce

### ✨ Highlights

- The **queue clock** now sits immediately to the right of the bell. Clicking it while signed out shows a reminder to sign in to Lyssna.

## v1.8.0-6574573

### ✨ Highlights

- Sign in to Lyssna and click the **clock icon** beside the notification bell to see lyrics awaiting review. **What's New** keeps Releases, Feedback and Wanted together.

## v1.8.0-e286d95

### ✨ Highlights

- **What's New** fits all four tabs on one row. Narrow sidebars keep the selected tab's name and show icons for the others.

## v1.8.0-b9a58fb

### ✨ Highlights

- **In queue** in the notification bell now shows the full public list of pending lyric submissions, newest first. See the total, check local submission times and choose **Load more** to browse older entries.

## v1.8.0-c596eb9

### ✨ Highlights

- Open the notification bell and choose **In queue** to see songs from **Wanted** awaiting review. Anyone can browse this partial list and play available tracks without signing in to Lyssna.

## v1.8.0-ed2e240

### ✨ Highlights

- **TTML Creator** sends rapid pause and resume commands without waiting for the previous playback update when Spotify can confirm local playback immediately.

## v1.8.0-775f179

### ✨ Highlights

- **LRCLIB** and **Unison** retry without the track length when the first lookup finds no match. This can recover lyrics when Spotify lists a different duration.

## v1.8.0-1c5e8d4

### ✨ Highlights

- **See all patch notes** opens GitHub's formatted patch notes on Canary and Beta.

## v1.8.0

### Lyssna Lyrics 1.8.0 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- Click a synced lyric on your computer to jump to that line on your phone or another active **Spotify Connect** device.
- Open **Seasonal effects** from the snowflake beside your account. Choose **Winter songs**, **All songs** or **Off**, then customize the snow, frosted edges and icy lyric glow.
- Choose what **Auto fetch** does when TTML Creator opens. Preview your draft first, run or skip automation, and use **Remember my choice** to save your preference.
- Sort playlists by **Progress** to find missing recordings. **Auto Record** can fill the gaps and pause when every track is complete.

### 🎤 Lyrics

- **Word filters** is now **Lyric styling** under **Lyrics > Language**. Choose **Sentence case** to tidy up capitalization during playback while keeping saved lyrics untouched.
- **Animated artwork** blends colors from Spotify Canvas or Apple Music artwork into the background. **Space Gravity** adds controls for rotation, bounce and showing only the current line with its backing vocals.
- Scrolling follows active backing vocals without jumping back to the lead. Instrumental countdown dots now sit above the next section heading.
- Static lyrics appear at 75% size without hover effects. **Unison** starts off on new installs and after a source reset. Saved source choices stay unchanged.

### ✍️ TTML Creator

- Manage starting lyrics, Genius lookups, syllable splits, tempo detection and formatting in **Creator Settings > Automation**. **Reset to source** pauses automation for that draft until you run **Auto fetch** again.
- Signed in? Use **Genius > Link Genius song...** to correct a match by URL or song ID. Releases with the same recording ID can share a match. Existing local links stay private until you share them.
- **Suggested Duet** can put the most frequent lead on the main side when Spotify's first artist sings fewer than 40% of named lead lines. Adjust the threshold under **Settings > Vocals**. Suggested singer colors blend for group vocals.
- Overlapping background vocals get separate rows on the spectrogram, making newer words easier to select. **Voice view** starts on unless you've saved a preference.
- **Split all syllables** handles hyphenated and partially split words while preserving existing timing boundaries.
- Spotify's **Crossfade** turns off during editing and draft preview. Your previous setting returns when you finish, unless Auto Record is still running.

### ✅ Formatting and submissions

- Use **Fix all** in **Formatting check** to apply clear suggestions in one undoable edit. Automatic fixes now follow song-wide lowercase and uppercase styles.
- Before submitting edits to an Apple Music or community word sync, compare lyrics, sections, timing and syllable breaks line by line. See your estimated credit and how automatic and manual edits affect it.
- **Resend for review** shows what changed since your previous submission. New drafts and line syncs can go straight through when all checks pass.

### 🎧 Recording and storage

- Recording now uses **100% Spotify volume**. Confirm before sharing and choose a recording output on supported desktops. Lyssna restores your previous output when sharing ends.
- Green shows V3 recording progress and yellow shows older V2 coverage. Your previous recording stays available until the upgrade finishes.
- **Skip to missing** gives quiet endings more lead time. **Auto Record** temporarily disables Crossfade and AutoMix and restores your previous repeat mode when the playlist is complete.
- In **Manage Stored Data**, search saved audio by song, artist or album, filter by playlist and select multiple recordings. You can also right-click a track and choose **Delete saved audio**.

### ⚙️ Playlists and Spotify Tweaks

- Resize the **Progress** column or enable **Spotify Tweaks > Playlists > Reorder playlist columns** to drag headings into place.
- **Submissions** playlists now require a 30% credit share unless you enable **Include minor contributions**. Refresh an existing playlist to apply the change.
- Paste a Spotify song link into **Wanted** and choose **Claim** to reserve it for 24 hours, or **Ask** to request lyrics.
- Starry Night users can keep the playbar at the bottom under **Spotify Tweaks > Spotify buttons and panels**. TTML Creator uses this layout automatically.
- **Account** stays visible in Spotify's profile menu by default. Enable **Settings > Advanced > Connection status** to check Lyssna services from Spotify's top bar.

### 🛠️ Fixes

- Lyssna keeps the current sync during temporary lookup failures and finds available Apple Music syncs more reliably.
- TTML Creator's playhead moves more smoothly when pausing, seeking and resuming. Timing keys still follow Spotify's playback position.
- Replaying a song can repair short recording gaps that previously left progress stuck at 99%.

## v1.7.0-a23510c

### ✨ Highlights

- **Spotify Tweaks** now leaves **Account** visible in the profile menu by default. Saved preferences stay unchanged.

## v1.7.0-f58d31f

### ✨ Highlights

- With Starry Night installed, turn on **Keep Starry Night's playbar at the bottom** under **Settings > Spotify Tweaks > Spotify buttons and panels** to use Spotify's bottom player and small cover art outside TTML Creator.

## v1.7.0-ca3f925

### ✨ Highlights

- Update prompts stay in the bottom-right corner when Starry Night puts Spotify's player in the sidebar.

## v1.7.0-78c4f7c

### ✨ Highlights

- **TTML Creator** moves Starry Night's playback controls and progress bar to the bottom and swaps the spinning record for a small, still cover while editing.
- The **Auto fetch** prompt now marks running automation as **Recommended**. You can still skip it and load lyrics.

## v1.7.0-61e9d13

### ✨ Highlights

- Use **Fix all** in TTML Creator's **Formatting check** to apply clear suggestions in one undoable edit.
- Static lyrics now appear at 75% size without hover effects.

### ✍️ TTML Creator

- Automatic fixes now recognize song-wide lowercase and uppercase suggestions and retry checks deferred while typing.
- The playhead moves more smoothly when Spotify takes time to resume. Creator also listens for media keys when Spotify passes them through.

## v1.7.0-ed5f7b7

### ✨ Highlights

- **TTML Creator** keeps the playhead from jumping backward when Spotify reports a pause late. Timing keys still use Spotify's position during the visual correction.

## v1.7.0-2ecfb02

### ✨ Highlights

- **TTML Creator** spaces overlapping vocals evenly across the spectrogram. The second vocal starts halfway down for a duet. With three vocals, the second and third start one-third and two-thirds down.

## v1.7.0-155a327

### ✨ Highlights

- **TTML Creator** turns off Spotify's **Crossfade** as soon as you open the editor and keeps it off through draft preview. Your previous setting returns when you exit preview or close the editor without a preview, unless **Auto Record** is still running.

## v1.7.0-60e73a7

### ✨ Highlights

- **TTML Creator** stacks overlapping background words in separate spectrogram rows, even on the same line. Earlier words sit above later ones so you can see each start time and drag the right word.

## v1.7.0-46aeab9

### ✨ Highlights

- **TTML Creator** smooths forward jumps when you pause and resume several times in a row. Timing keys follow Spotify's playback position while the marker catches up.
- **Diagnostic logging** now records large steps in the spectrogram playhead.

## v1.7.0-3b17842

### ✨ Highlights

- **TTML Creator** keeps the playhead steady when you pause during a seek. Resuming now smooths out small differences between the marker and Spotify's position.
- **Diagnostic logging** includes seeks and resume timing to help identify remaining jumps.

## v1.7.0-cca805c

### ✨ Highlights

- **TTML Creator** now freezes the playhead as soon as Spotify signals a pause, including when Spotify handles Space before the editor. This helps prevent the timer from running ahead and snapping back.

## v1.7.0-9b269e8

### ✨ Highlights

- **TTML Creator** shows available lyrics behind the **Auto fetch** prompt. With **Start with available lyrics** enabled, you can skip automation and still open the original lyrics in an empty draft.
- The **Auto fetch** prompt now matches the grey Settings background.

## v1.7.0-55a624d

### ✨ Highlights

- **TTML Creator** holds the playhead where you press Space while Spotify confirms a pause. Tap calibration no longer shifts the spectrogram marker when you pause.
- **Diagnostic logging** now records pause timing and playhead updates to help track down lingering delays.

## v1.7.0-13b15bf

### ✨ Highlights

- **New Year fireworks** bring words back in lyric order when you jump to a line or replay the active line. Later words still fade in just before they're sung.

## v1.7.0-1febc86

### ✨ Highlights

- **TTML Creator** opens behind the **Auto fetch** prompt so you can see your draft before choosing. Turn on **Remember my choice** to always run or skip automated tasks.

## v1.7.0-8292a09

### ✨ Highlights

- **Frosted edges** now mixes branching ice and scattered snow crystals for a softer, less repetitive border on the lyrics page and Now Playing card.

## v1.7.0-2deb3e3

### ✨ Highlights

- **TTML Creator** explains its automated tasks before running them. Choose **Yes** or **No** for this session, or save your choice with **Yes, every time** or **Disable automated tasks**.
- Change the default under **Creator Settings > Automation > When Creator opens**. You can still load **Current lyrics** manually or use **Auto fetch** for one song.
- **Auto fetch** shows a spinner while tasks run and a checkmark when they finish, including when Creator starts them automatically.

## v1.7.0-e4bd792

### ✨ Highlights

- **TTML Creator** now uploads line syncs and new drafts automatically when you click **Submit** and all checks pass. Credit estimates appear only for existing Apple Music or community word syncs.
- You can still review warnings, skipped checks and changes to previous submissions before uploading.

## v1.7.0-721ad6a

### ✨ Highlights

- **TTML Creator** waits for complete line timing before applying automatic case fixes to partially timed lines. Moving a word to the front no longer lets a line-start correction capitalize a later word or syllable.

## v1.7.0-8016c13

### ✨ Highlights

- **Voice view** starts on in the TTML Creator spectrogram unless you've saved a preference.
- The walkthrough opens the spectrogram for the waveform step and explains how to record Spotify audio for a clearer view.

### 🛠️ Fixes

- Walkthrough cards stay inside the editor so Spotify's sidebar won't cover the instructions or navigation buttons.

## v1.7.0-c91c771

### ✨ Highlights

- Open **Seasonal effects** and choose **Winter songs**, **All songs** or **Off** for the winter event. Adjust snow density, flake size, fall speed, wind and music response.
- Add **Frosted edges** and **Icy lyric glow** to the lyrics view and Now Playing card. **Reduce motion** keeps the snow still.

### 🛠️ Fixes

- Wrapped checks availability when you select **Get Started**. Removed the startup check and background polling.
- Lyssna remembers missing Unison lyrics for five minutes and keeps uncurated misses in diagnostics only.

## v1.7.0-ea0eb51

### ✨ Highlights

- With **Display uncurated lyrics** on, Lyssna now remembers when no matching lyrics are available and reuses that result until it needs a refresh.

## v1.7.0-bc1bd5e

### ✨ Highlights

- **New Year fireworks** burst at different heights and more often on the left. Some lyrics swoop down before climbing into the burst.

## v1.7.0-a8b7130

### ✨ Highlights

- Admins can open **Seasonal effects** year-round to preview snowfall, countdowns and fireworks on this Spotify instance. Choose **Stop preview** to return to the live calendar.

## v1.7.0-299e172

### ✨ Highlights

- **New Year fireworks** now use real recordings of rocket whistles, bursts and crackles. **Firework sound volume** defaults to 30% and keeps your saved level.

## v1.7.0-8f04a98

### ✨ Highlights

- Turn up **Firework sound volume** in **Seasonal effects** to hear whistles, booms and crackles follow New Year fireworks across the screen. Sound starts at 0% and stays muted during Lyssna recording.

## v1.7.0-52bc90b

### ✨ Highlights

- Click a synced lyric on your computer to jump to that line on your phone or another active **Spotify Connect** device.

### 🛠️ Fixes

- Lyssna now logs missing uncurated lyrics as information. Spotify's developer console can still show the server's HTTP 404 separately.

## v1.7.0-456cb8a

### ✨ Highlights

- **Canvas** now sorts the title, artist, clock and **Up next** rows together from shortest to widest. Long song titles can sit below the countdown.

## v1.7.0-7bbec67

### ✨ Highlights

- Streaming with friends? Turn on **Full celebration in every time zone** in **Seasonal effects** to share the big countdown, greeting and 30-second fireworks finale at each midnight.

## v1.7.0-f1ec482

### ✨ Highlights

- **Seasonal effects** moved from **Effects** to the square button left of **Sign in** or your account name. The snowflake changes to a firework during the New Year event.

## v1.7.0-fcb8f17

### ✨ Highlights

- In **Canvas**, the song details sit above the New Year countdown. The wider of the clock and **Up next** rows sits at the bottom.
- At local midnight, the small dial glides into the final ten-second countdown as the other text fades away.

### 🛠️ Fixes

- Lyssna reuses Spotify and iTunes results and pauses lookups after rate limits. Missing songwriter credits no longer trigger an iTunes search.

## v1.7.0-24b2ecf

### ✨ Highlights

- **New Year fireworks** follow your animation frame rate setting for smoother word flights.
- Returning lyrics fade and wipe into view 250 ms before their cue, then highlight as usual.

## v1.7.0-e218149

### ✨ Highlights

- **New Year fireworks** carry words higher and farther across the screen before they burst.
- **Countdown rings** have rounded ends and a continuous stroke without dots halfway around.

## v1.7.0-1540e82

### ✨ Highlights

- **New Year fireworks** now pick words from the bottom third of the visible lyrics and launch them upward before they burst into letters.

## v1.7.0-54eae10

### ✨ Highlights

- The **New Year countdown** now has separate rings for the hour and minute. A teal ring fades in when the next city celebrates before the hour and fades out at midnight there.

## v1.7.0-c228704

### ✨ Highlights

- **TTML Creator** shows your current and estimated credit before you submit or resend a sync. Expand the breakdown to see how imported sections, automatic timing and manual edits affect your share.
- Review every submission, even when formatting passes. You can submit while the estimate loads.
- Drafts and saved versions now remember Genius imports, automatic splits, formatting fixes and automatic readings.

## v1.7.0-656e677

### ✨ Highlights

- Automatic lyric scrolling now skips redundant layout checks that could cause brief stutters.
- The **New Year countdown** and lyric fireworks do less work between frames.

## v1.7.0-8e64e40

### ✨ Highlights

- In **Canvas**, the New Year countdown stays centered above the song details, even when the title is short.

## v1.7.0-fc19b0a

### ✨ Highlights

- The **New Year countdown** ring now drains smoothly between seconds, including during the final ten seconds.

## v1.7.0-3645150

### ✨ Highlights

- The **New Year countdown** now uses your lyrics font, with solid white digits, green separators and a simple progress ring around the Lyssna microphone.

## v1.7.0-063819c

### ✨ Highlights

- **New Year fireworks** lift random words out of visible lyrics and scatter their letters into spinning sparks. Even words without animations can fly.
- Upcoming words return just before they're sung. Rewind to bring back words you want to read again.

## v1.7.0-83aedb6

### ✨ Highlights

- The **New Year countdown** floats over the artwork. See country flags and the next cities celebrating on one line below the clock.

## v1.7.0-9d72142

### ✨ Highlights

- **New Year fireworks** launch glowing copies of the words being sung. Watch them trail across the screen and burst into green sparks.
- The **New Year countdown** has a green theme and an opaque clock face that stays readable over bright artwork.

## v1.7.0-5842059

### ✨ Highlights

- See which cities celebrate next alongside your local **New Year countdown**. After your midnight, the timer follows each remaining time zone around the world.
- Fireworks now celebrate half-hour and quarter-hour time zones too.

## v1.7.0-2dab848

### ✨ Highlights

- **New Year fireworks** return to their original rhythm and softer glow, with slightly larger bursts and richer colors.

## v1.7.0-5e18b88

### ✨ Highlights

- **New Year fireworks** are bigger and brighter, with longer trails that stand out against bright artwork and Canvas videos.

## v1.7.0-c299b58

### ✨ Highlights

- The **New Year countdown** stays the same size and its label stays centered as the seconds tick down, even with custom fonts.

## v1.7.0-f9f98fc

### ✨ Highlights

- The **New Year countdown** now tops out at 2.2x its original size in Canvas and cover art views.

## v1.7.0-91de669

### ✨ Highlights

- The **New Year countdown** now appears up to three times larger. In Canvas it sits beside the song details or above them when space is tight. With cover art it sits below the song details.

## v1.7.0-fe0bd8c

### ✨ Highlights

- During the **New Year** event, a gold countdown dial expands for the final ten seconds and reveals the new year at midnight.
- Hourly fireworks now feature rising rockets and trails of falling sparks. Local midnight gets a longer show with paired bursts and a faster finale.

## v1.7.0-bd129fc

### ✨ Highlights

- Lyrics now scroll down to active backing vocals when the lead still fits on screen. The view stays there when the backing vocals finish, so it won't jump back up.

## v1.7.0-e6769cf

### ✨ Highlights

- Find **Snowfall** under **Settings > Effects > Seasonal**.
- During the New Year event, choose whether to show a countdown to local midnight and hourly fireworks as time zones ring in the new year.
- Enjoy a longer fireworks show and a **Happy New Year!** greeting at your midnight. **Reduce motion** keeps fireworks off.

## v1.7.0-19aa5e1

### ✨ Highlights

- **Manage Stored Data** now saves track details when recording starts. Older recordings remember details as you browse, with fewer repeat requests while scrolling.
- Use **Recording details cache** to clear saved names and cover links without deleting audio. Deleting a recording also removes its cached details.

## v1.7.0-02ebcb6

### 🛠️ Fixes

- Playback and **TTML Creator** now use the shared dictionary for "se/mi". Fresh installs also include the latest dictionary corrections offline.

## v1.7.0-79bfbe1

### 🛠️ Fixes

- "Revolutionaries" now follows your remembered splits, the shared dictionary and the usual syllable suggestions in playback and TTML Creator.

## v1.7.0-3f95961

### 🛠️ Fixes

- Playback and **TTML Creator** now use the whole word to refine partial syllable splits. For example, "Revolution/ar/ies" becomes "Re/vo/lu/tio/na/ries" while keeping the original beats.

## v1.7.0-3a6c1de

### 🛠️ Fixes

- **Auto split syllables on existing word syncs** now splits longer pieces of partially split words and corrects misplaced "-ing" breaks during playback.

## v1.7.0-01fef7c

### 🛠️ Fixes

- **Split all syllables** can now split longer pieces of partially split words while keeping existing timing boundaries.

## v1.7.0-d96266c

### ✨ Highlights

- **Auto fetch** now appears before **Reset to source** in TTML Creator.

## v1.7.0-ff78e58

### ✨ Highlights

- **Reset to source** in TTML Creator now pauses automatic changes for that draft, even after you reopen it.
- Use **Auto fetch** beside the reset button to run your enabled automations on the current draft and resume automatic lookups.

## v1.7.0-575dd5e

### ✨ Highlights

- **TTML Creator** now previews changes to existing community syncs before you submit. Check section headers, syllable splits, timing and lyrics line by line.
- **Resend for review** shows what changed since your previous submission.

## v1.7.0-4cecee4

### ✨ Highlights

- **TTML Creator** now pauses before submitting edits that keep Apple Music timing. See whether only section headers changed or how many lines have different syllable splits.
- Expand **Review changes by line** to compare the original sync with your submission. Purple highlights show changed splits, with dots between syllables.

## v1.7.0-475a559

### ✨ Highlights

- **Split all syllables** now handles both halves of hyphenated words like **semi-automatic** while keeping existing syllable cuts and timing boundaries.
- **Playlist cover art** prepares thumbnails and retries missing covers during startup so the **Add to playlist** menu can show them on first hover.
- The lyrics view does less work while you resize Spotify. Offscreen lyrics and the scrollbar finish updating after the window settles.

## v1.7.0-8057d54

### ✨ Highlights

- When signed in, **TTML Creator** now uses shared Genius matches for recordings with the same ISRC. Lyrics, sections, singer credits, translations and romanization follow the shared match.
- Open **Genius > Link Genius song...** to correct a match by URL or song ID, mark a recording as having no Genius page, or clear the match. Only reviewers can change a reviewer's choice.
- Existing local links stay private until you choose **Save shared match**.

## v1.7.0-8e7848f

### ✨ Highlights

- Approving lyrics now clears the uncurated notice immediately. With **Display uncurated lyrics** enabled, a stale copy of the same revision no longer hides reviewer credits.

## v1.7.0-dc753f1

### ✨ Highlights

- Instrumental dots now appear above the next section heading during mid-song breaks, just like at the start of a song.

## v1.7.0-2e1dc58

### ✨ Highlights

- Instrumental dots at the start of a song now appear above the first section heading, such as **Verse**.

## v1.7.0-1cda859

### ✨ Highlights

- **TTML Creator** checks more credited artists when searching Genius and removes soundtrack credits while keeping song subtitles.
- Use **Genius > Link Genius song...** to save a lyrics URL or song ID, or clear a match. Linked imports require Lyssna sign-in.
- Successful matches stay on this device and carry over to other Spotify releases with the same ISRC.

## v1.7.0-a6c8cbe

### ✨ Highlights

- When you stop sharing audio, **Recording output** now checks that Spotify switched back to your previous device and retries if needed. Lyssna can also finish restoring the output after a reload.

## v1.7.0-36530ae

### ✨ Highlights

- The **Recorded** playlist column and sort option are now called **Progress**. Your saved sort order stays the same.

## v1.7.0-0a167ca

### ✨ Highlights

- **Auto Record** now turns on playlist repeat while recordings are missing and pauses when all tracks have complete V3 recordings, even when sorted by **Recorded** or **Random**.
- Fullscreen instrumentals with a Canvas now center the toolbar and Play button, fade the visualizer around the video, and move song details above the controls as they appear.
- The **Connection status** indicator now lines up with Spotify's controls and sits to the right of **Update Spotify** when it appears.

## v1.7.0-91f1c7b

### ✨ Highlights

- **Skip to missing** and **Auto Record** now start up to 10 seconds before gaps near the end of a song, giving the recorder time to pick up audio before a quiet fade.
- **Auto Record** temporarily disables Spotify's Crossfade and AutoMix to keep transitions from cutting off endings. Your previous settings return when recording and editing stop.

## v1.7.0-cec0d1c

### ✨ Highlights

- **Auto Record** repeats the playlist until every song has a complete V3 recording, then pauses playback and restores your previous repeat mode.
- Turn on **Skip if V3 is 100%** in the recording meter to jump between missing sections and advance as soon as the song reaches 100%.
- When audio is missing at the end, automatic jumps and **Skip to missing** start three seconds before the gap.

## v1.7.0-bd5d207

### ✨ Highlights

- **TTML Creator** suggests shared artist colors and blends them for group vocals. Song-specific colors take priority. Turn off **Suggest singer colors** under **Settings > Automation**.
- Reviewers can save or clear an artist's shared default from the singer color picker.
- Enable **Settings > Advanced > Connection status** to see Lyssna API ping in Spotify's top bar. Click it to check services and copy diagnostics.

## v1.7.0-067e048

### ✨ Highlights

- **TTML Creator** now checks Genius for missing singers when a song already has sections. It matches singers to lines and words while keeping your headings, credits and timing.
- Open **TTML Creator > Settings > Automation** to manage Genius sections and singers, starting lyrics, formatting, explicit version selection, hyphen spacing and pausing on repeat. Duet suggestions, auto-splitting, BPM detection and predictive timing are here too.

## v1.7.0-c0dc870

### ✨ Highlights

- In **Wanted**, paste a Spotify song link and choose **Claim** to reserve it for 24 hours without requesting it first. Choose **Ask** to request lyrics instead.

## v1.7.0-e4d425e

### ✨ Highlights

- When sorting by **Recorded**, progress updates live while the song stays in place. The list reorders when the song changes or recording reaches 100%.

## v1.7.0-6e9f5bd

### 🛠️ Fixes

- Reopening a playlist sorted by **Recorded** now reapplies your saved direction so the rows match the arrow without two extra clicks.

## v1.7.0-5d262be

### ✨ Highlights

- Playlists sorted by **Recorded** now reorder automatically as recordings progress, upgrade to V3 or get deleted. Your chosen sort direction stays the same.

## v1.7.0-97dad69

### ✨ Highlights

- Sort playlists by **Recorded** to see unrecorded tracks first, then V2, then V3. Click again to reverse the order. Tracks within each version sort by recording progress.

## v1.7.0-938bf34

### ✨ Highlights

- **Unison** is now off by default on new installs and when you reset lyric sources. Your saved source choices stay the same.

## v1.7.0-7ccfec3

### ✨ Highlights

- With **Animated artwork** selected, Canvas now shows more of the video and fades its top and side edges into the blurred background.

## v1.7.0-b2891c5

### ✨ Highlights

- **Canvas in lyrics** now blends the video's colours into a soft blur behind the lyrics. Choose **Animated artwork** under **Background** to see it with Spotify Canvas or Apple Music animated artwork in the Canvas layout.

## v1.7.0-3cc5005

### ✨ Highlights

- In **TTML Creator > Settings > Vocals**, adjust **Minimum lead share for primary artist**. When Spotify's first artist sings fewer than 40% of named lead lines by default, suggested Duet puts the most frequent lead on the main side. Background vocals do not count.
- Set the slider to **0%** for the previous behavior. To update an existing draft, choose **Genius > Apply suggested Duet**.

## v1.7.0-dc60088

### ✨ Highlights

- Instrumental countdown dots appear again before the first lyric when the intro lasts at least 2.5 seconds.

## v1.7.0-dcc7ab4

### ✨ Highlights

- Turn on **Spotify Tweaks > Playlists > Reorder playlist columns** to drag headings when the Recorded column is visible. This is off by default.

### 🛠️ Fixes

- Reordered playlist headings and song details stay on one row.
- Replaying a song can now repair multiple short recording gaps, including gaps more than 30 seconds from either end.

## v1.7.0-8cd449c

### ✨ Highlights

- **Spotify Tweaks > Playlists** now scans your library for playlist folders at startup and every 6 hours. You can still choose **Scan library** to refresh them anytime.

## v1.7.0-9580d13

### ✨ Highlights

- When recording controls are available, right-click a song and choose **Delete saved audio** to remove its partial and complete recordings from this device.

### 🛠️ Fixes

- Recordings stuck at 99% can now recover from short capture stalls when a previous recording or replay confirms the music is continuous.

## v1.7.0-bc185ca

### ✨ Highlights

- Turn on **Effects > Space Gravity** to adjust maximum rotation and spin speed, or make words bounce off each other.
- Enable **Current line only** to fade between sung lines with their backing vocals.

## v1.7.0-dffaedd

### ✨ Highlights

- With **Recorded** enabled, drag playlist headings sideways to rearrange columns. Your order is saved on this device.

## v1.7.0-aece094

### 🛠️ Fixes

- Playlist counts and durations stay clear of the owner's name and avatar.
- Drag the divider beside **Recorded** to resize the column. Double-click to reset.

## v1.7.0-4a88a39

### 🛠️ Fixes

- Short audio dropouts can now be flagged as missing so you can revisit them with **Skip to missing**.

## v1.7.0-4204107

### 🛠️ Fixes

- Existing V2 recordings now have yellow progress rings. Percentage text stays neutral, including at 100%.

## v1.7.0-3dce2a3

### ✨ Highlights

- Recording upgrades show **V3 / V2** percentages together. Green shows new progress and yellow shows remaining V2 coverage.

## v1.7.0-3efc1a4

### 🎤 Lyrics

- **Sentence case** now preserves existing sentence casing and keeps words like "'til" and "'cause" lowercase mid-sentence.

## v1.7.0-861d22f

### ⚙️ Settings

- Recording now uses **100% Spotify volume**. Confirm before each share and choose an output on supported desktops.
- **Skip if V3 is 100%** lets older recordings upgrade. The previous copy stays available until V3 is complete.

## v1.7.0-4024a12

### ⚙️ Settings

- On supported desktop clients, choose **Tools > Recording output** to use a specific device at 100% Spotify volume during recording. The default stays at 50% on your current output.

## v1.7.0-616b973

### ⚙️ Settings

- Search **Saved audio** by song, artist or album in **Manage Stored Data**. Open **Playlist** beside the search bar to narrow results to a Spotify playlist.

## v1.7.0-93c8a6c

### ⚙️ Settings

- **Manage Stored Data** now supports **Select all**, Shift-click for ranges, and Ctrl-click or Cmd-click to toggle individual rows.

## v1.7.0-444e2ff

### 🛠️ Fixes

- **Submissions** playlists now require at least a 30% share unless **Include minor contributions** is enabled. Refresh to apply the cutoff to existing tracks.

## v1.7.0-1bf93d3

### ✨ Highlights

- **Sentence case** now recognizes thousands of names, brands, places and acronyms. Dictionary corrections arrive automatically and work offline after syncing.

### 🛠️ Improvements

- Individual downloads can run alongside bulk jobs. Interrupted jobs resume when Spotify reopens on the same account.

## v1.7.0-3083fd5

### ✨ Highlights

- Added a right-click shortcut for eligible songs.

## v1.7.0-bae1162

### 🛠️ Fixes

- Playlist sort arrows now follow the selected column immediately.
- Progress rings now close fully at 100%.
- Tidied up playlist controls and added track details to the progress popup.

## v1.7.0-d5f9771

### ⚙️ Playlists

- Fixed duplicate sort arrows in the playlist progress column.

## v1.7.0-84a513d

### 🛠️ Fixes

- Restored the duration clock and separated the playlist sort arrow from Spotify's column chooser.

## v1.7.0-8b292d8

### 🎤 Lyrics

- **Word filters** is now **Lyric styling** under **Lyrics > Language**. Choose **Sentence case** to capitalize lines, quotes and familiar names during playback without changing saved lyrics.

## v1.7.0-e40da85

### 🎤 Lyrics

- Songs with all-lowercase lyrics now use lowercase section labels in playback, TTML Creator and updated TTML files.

## v1.7.0-6ed5ea0

### ✍️ TTML Creator

- Automatic formatting no longer interrupts Genius section imports.
- **Fix capitalisation** now handles lead and backing vocals together.

## v1.7.0-d482f38

### ⚙️ Playlists

- Optional playlist progress now has its own column. Click the header to sort or reverse the order.

## v1.7.0-78fecaa

### 🎤 Lyrics

- Songs with one singer across all section headers now stay white by default. Custom singer colors still apply.

## v1.7.0-388f44a

### ⚙️ Playlists

- **Reviewed** and **Combined** playlists can now refresh automatically after you approve a sync.
- Improved playlist progress indicators, sorting and responsiveness when working with saved data.

## v1.7.0-b1c5904

### ⚙️ Settings

- **Manage Stored Data** now supports sorting, continuous scrolling and multi-select. Deleting saved items asks for confirmation.

## v1.7.0-3f2c1ab

### 🎤 Lyrics

- Fixed cases where a cached miss could make **lrc.red** or another fallback win over an available **Apple Music** sync.
- Keep the current Lyssna or Apple Music sync during temporary lookup failures and retry sooner without a manual refresh.
- Diagnostic exports now show source order, timing quality and which source won, without recording lyric text or song IDs in these events.

## v1.7.0

### Lyssna Lyrics 1.7.0 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- Follow lyrics syllable by syllable. Choose **Syllables** under **Lyrics > Timing and scrolling > Experimental word sync** to estimate timing for plain or line-synced lyrics.
- **Check formatting (Beta)** in TTML Creator catches issues while you edit. Jump to a flagged line, apply a suggested fix or dispute an eligible error.
- Find your next song to sync in **What's New > Wanted**. Listen, open an artist's Spotify profile or bookmark a request to claim it for 24 hours.
- Turn your Lyssna work into Spotify playlists under **Settings > Account > Playlist**. Each playlist gets its own color, symbol and cover with your profile picture.

### 🎤 Lyrics

- Turn on **Auto split syllables on existing word syncs** to add or correct syllable breaks in Apple Music, lrc.red and LRCLIB lyrics. Lyssna and Unison syncs keep their original splits.
- Lyrics and section headings stay sharp while you scroll. Blur returns when playback takes over.
- Finished words settle smoothly. Romanization and translations now follow the main line's lift, glow and letter waves.
- Singer colors are easier to see, and hovering over an active line no longer causes a bright flash. **Rainbow** gives tall and slanted letters more room.

### ✍️ TTML Creator

- **Auto-split new drafts** starts on by default. Fast words get fewer splits or stay whole. Turn it off under **Settings > Timing**. Existing drafts stay unchanged.
- **Fix splits** and playback share Lyssna's English syllable guide. Corrections arrive automatically. Your custom splits stay on this device and take priority.
- Choose a color for each singer, drag names to reorder them and move lines between sections without losing voice assignments. Custom colors travel with exported TTML.
- **Use suggested Duet** keeps the first Spotify artist on the main side and switches sides when the lead changes. Background vocals stay with their lead.
- **Genius** can find sections before you add timings, match shortened singer names to Spotify credits and fill missing English translations.
- Undo and redo return to the word you timed. Clicking a word or seeking on the timeline clears the previous selection.

### ✅ Formatting and submissions

- Once you start timing a draft, TTML Creator sends the timed lyrics to Lyssna for a live check after you pause editing. It can automatically fix capitalization, regional spelling, dashes and quotes. **Undo** restores the previous text.
- **Submit** and **Resend** skip the review window when all checks pass. You can also update a pending submission before a reviewer requests changes.

### 🎧 Playlists and Spotify Tweaks

- Choose **Submissions** for originals and credited edits, or **Contributions** for edits to other people's songs. Sort your playlist, include smaller contributions and refresh on upload, on a schedule or manually.
- Reviewers can also create **Reviewed** and **Contributions & Reviews** playlists. These refresh manually and exclude self-approvals.
- **Refined share menu** adds **Copy Clean URL** to playlists. **Playlist cover art** preloads images for **Add to playlist**.

### 🔍 Reviewing

- A speech bubble marks prior reviewer activity. **Summary** brings submissions, revisions, comments and decisions together. Click a username to open their profile inside Spotify.
- Preview earlier versions beside **Open on site**, restore individual lines and use **Approve with edits** to save corrections with credit.
- Type a colon and two letters for emoji suggestions in comments, decision notes and **Sync feedback** replies.
- Admins and moderators with staff access can choose **Split word > Shared dictionary** to update English syllable breaks for everyone.

## v1.6.0-2f29cd8

### ✍️ TTML Creator

- Admins and moderators with staff access can right-click an English word and choose **Split word > Shared dictionary** to add or update a split for everyone. Choose **Keep whole** to prevent splitting.
- The shared editor shows the full word, even when you start from a single syllable. Saving leaves your draft and personal splits unchanged.

## v1.6.0-b2915a4

### 🎤 Lyrics

- **Auto split syllables on existing word syncs** now corrects misplaced syllable breaks in Apple Music, lrc.red and LRCLIB lyrics. Lyssna and Unison syncs keep their original splits.

## v1.6.0-663833c

### ✍️ TTML Creator

- The editor and estimated playback now share Lyssna's English syllable guide. Once the API update rolls out, dictionary corrections will arrive automatically. Offline splitting and personal splits still work.
- **Check formatting** can apply syllable corrections when the API suggests them. Moving a split keeps the timings. Merging pieces preserves the word's start and end.

## v1.6.0-89fec8c

### ✨ Highlights

- Each Lyssna playlist type now has its own cover color and symbol. Use **Refresh** in **Account > Playlist** to update existing covers.

## v1.6.0-a2aba07

### ✨ Highlights

- Choose **Account > Playlist > Playlist type** to create a separate **Contributions** playlist for credited edits to other people's songs.
- Reviewers can also create **Reviewed** or **Contributions & Reviews** playlists. These include other people's syncs you approved and refresh manually.
- Each playlist has its own artwork, sort order, and Spotify link. Your existing **Submissions** playlist stays linked.

## v1.6.0-f3e7ed9

### 🎤 Lyrics

- Contributor pictures in lyric credits now overlap less, matching Lyssna App.

## v1.6.0-5aa95c3

### 🔍 Reviewing

- Click usernames in the review queue, submission details, or **Summary** to open Lyssna profiles inside Spotify.

## v1.6.0-3bb1564

### 🎤 Lyrics

- Romanization and translations beneath the lyrics now use the same lift, scaling, glow, and letter waves as the main line.

## v1.6.0-4169eb6

### ✨ Highlights

- Click any artist in **Wanted** to open their Spotify profile. If the profile is unavailable, Spotify searches for that artist.

## v1.6.0-9f7215c

### 🛠️ Fixes

- The lyrics source dropdown now has a subtle border and shadow to separate it from the background.

## v1.6.0-f464340

### 🛠️ Fixes

- The lyrics source dropdown now leaves a small gap beside the toolbar so the two no longer overlap.

## v1.6.0-8112755

### ✨ Highlights

- **Sync queue** is now **Wanted** in **What's New**. Browse compact rows with cover art, artists, request counts and listeners, styled like Spotify releases.
- Click a linked title or cover to open the track, use **Play** to listen, or select the bookmark to claim it for 24 hours. Select the green bookmark to release your claim.

## v1.6.0-4819f56

### ✨ Highlights

- **Word sung by** and **Line sung by** now open compact singer lists in TTML Creator. Hover or click to choose a singer for one or more words or lines.

## v1.6.0-cd52f49

### ✨ Highlights

- Right-click a word, line or section in **TTML Creator** to see action icons matching the Lyssna app.

## v1.6.0-8efd307

### ✨ Highlights

- **Fix splits** now checks speech suggestions for words missing from the dictionary. It can correct **an/oth/er** and **an/o/ther** to **a/no/ther** while keeping the original timings. Your saved splits still take priority.

## v1.6.0-9424c55

### ✨ Highlights

- Submission playlists now use your Lyssna username. The next refresh renames **My Lyssna Submissions** and keeps custom playlist names.

## v1.6.0-d382c9e

### ✨ Highlights

- With **Spotify Tweaks > Refined share menu** enabled, playlist menus now show **Copy Clean URL** in place of **Share**. Copy a playlist link in one click without tracking parameters.

## v1.6.0-da39dda

### ✨ Highlights

- **Check** now applies Lyssna's suggested capitalisation, regional spelling, dash and quote fixes when it can preserve timing. Use **Undo** to restore the previous text.
- Opening **Check** runs a fresh review. Spotify's explicit tag helps choose the version when Lyssna is unsure. **Go to line** keeps the selected line in view longer during playback.
- Moderators can set capitalisation per song and choose US, UK or Canadian spelling for a lead artist.

### ⚙️ Account

- The playlist **Refresh** icon spins while syncing. Refresh your cover to remove the contribution label unless the playlist includes minor contributions.

## v1.6.0-e7f5d67

### ✨ Highlights

- The **Account** tab now groups settings under **Account**, **Admin**, and **Playlist**. Only admins see **Admin**.
- Refresh your playlist to update its cover. It now says **Originals only** when every synced song is an original submission.

## v1.6.0-0a7083e

### ✨ Highlights

- Playlist sync messages now appear above the settings footer and disappear after three seconds.

## v1.6.0-ff095d4

### ✨ Highlights

- **My Lyssna Submissions** now refreshes on uploads and approvals by default. In **Account**, choose every 6, 12, or 24 hours, every 3 or 7 days, or manual refresh only.
- The playlist ID now uses a gray badge. Sync messages appear below the playlist controls.
- Playlist covers now load your profile picture separately to avoid a cached image blocking artwork updates. Click **Refresh** to retry a previous failure.

## v1.6.0-0783bc7

### ✨ Highlights

- **Playlist link** now shows the selectable Spotify playlist ID. **Open playlist** sits beside **Unlink**.

## v1.6.0-5e4a06b

### ✨ Highlights

- Playlist covers now show your Lyssna profile picture beside your @username. Select **Refresh** to update an existing cover. The cover preview is gone from Account settings.

## v1.6.0-caee870

### ✨ Highlights

- Create **My Lyssna Submissions** under **Settings > Account** using approved contributions linked to Spotify. **Refresh** updates the playlist linked on this device and keeps unrelated tracks you added.
- Sort by approval date, contribution share, title, artist or Lyssna plays. Turn on **Include minor contributions** to include shares below 10%. Original submissions always qualify.
- Preview a cover with the Lyssna logo, your username and your choices. The plugin generates it locally and uploads it to Spotify when you create the playlist or refresh with different options.

## v1.6.0-957d5a3

### ✨ Highlights

- TTML Creator retries temporary Genius failures once and keeps timing edits made while sections load. New drafts started by pasting untimed lyrics can also receive Genius sections automatically.

## v1.6.0-8266d6c

### ✨ Highlights

- **Submit** and **Resend** check formatting without opening a window. Only a fully clean result skips review. Warnings, errors, disputed findings, skipped checks and required song version choices open the review window.

## v1.6.0-067c930

### ✨ Highlights

- **Submit** and **Resend** continue automatically when the formatting check finds no unresolved errors and no song version needs choosing. Warnings alone no longer require acknowledgement.
- Instrumental dots no longer appear between a lead line and its attached background vocals.

## v1.6.0-1e0866a

### ✨ Highlights

- **Fix splits** in TTML Creator uses your saved splits and the shared dictionary to correct existing syllable breaks. It can also rejoin sounds like **woah** and **brr** when their pieces are untimed or timed continuously.
- Automatic suggestions now handle more compounds, plurals and stretched sounds. Words like **hap/pe/ning** get fewer splits when sung quickly.
- The **Lyssna** animator eases words and letters back into place while keeping finished words steady.

## v1.6.0-baa7293

### ✨ Highlights

- Open dropdowns now have a faint outer border with no divider between the selected value and the options.
- Review summaries now capitalise **Version** consistently, including **Submitted Version 2**.

## v1.6.0-35088d4

### ✨ Highlights

- Single-line **Summary** entries now sit vertically centred beside profile pictures. Longer messages keep their original alignment.

## v1.6.0-d0db1d6

### ✨ Highlights

- **Summary** replaces Conversation in Review. See who submitted each version and when, alongside comments, review notes and line restorations.
- Current submissions and edited review previews now credit **Lyssna Reviews**, just like older versions.

## v1.6.0-d2482a3

### ✨ Highlights

- Dropdowns across Lyssna Lyrics now open flush against the selected value, with full-width grey highlights for mouse and keyboard navigation. Font, section and singer suggestions keep their search fields.
- Historical review previews now credit **Lyssna Reviews** in the lyrics footer. The preview bar still shows the version number.

## v1.6.0-50cb554

### ✨ Highlights

- The **Review** version picker uses grey highlights across the full row for selection, hover and keyboard navigation.

## v1.6.0-6e0755d

### ✨ Highlights

- Hovering or using the keyboard in the **Review** version picker now highlights the full row in green. Only the outside corners are rounded.

## v1.6.0-f08e1b3

### ✨ Highlights

- In **Review**, the version picker expands into a single rounded control. The selected version stays in place while the other versions appear directly below or above it.

## v1.6.0-59afa28

### ✨ Highlights

- In **Review**, choose a version beside **Open on site** to preview it in the lyrics view. Older versions show their number in the footer. Return to the current version to edit or decide the submission.
- Removed **Compare TTML** and **Show submitted lyrics** from the sidebar. **Restore lines** remains available on earlier versions of pending submissions.
- **Check** in TTML Creator now uses the Lyssna app's green **Beta** badge.

## v1.6.0-8312ed9

### ✨ Highlights

- Lyrics and section headings stay sharp while you scroll through a song. Blur returns when the view follows the active line again.

## v1.6.0-15b3998

### ✨ Highlights

- Syllable suggestions in TTML Creator and automatic lyric splitting now preserve more compound word boundaries, including **with/out**, **with/in**, **week/end** and **heart/ache**.

## v1.6.0-edf2ad6

### ✨ Highlights

- TTML Creator's formatting panel follows **Liquid Glass** and opens centred under **Check** when space allows. The scrollbar stays inside the panel while the header and submission controls stay visible.

## v1.6.0-62a3aca

### ✨ Highlights

- **Check (Beta)** opens a compact glass panel in TTML Creator. Expand issues by category to see flagged lyrics, timing ranges, fixes and links to editor lines.
- Choose **Explicit** or **Clean** with one click and see the capitalisation style Lyssna uses. Moderators can change the style for songs led by that artist.
- Live checks run one at a time and skip outdated edits while you work.

## v1.6.0-82f8238

### ✨ Highlights

- The **Recording** dropdown in **Check formatting** now matches the other TTML Creator controls.

## v1.6.0-ebdbabe

### ✨ Highlights

- **Check (Beta)** in TTML Creator automatically sends timed draft lyrics to Lyssna for a formatting check 900 ms after you stop editing. See the error count or status on the toolbar and open Check to review suggestions.

## v1.6.0-412bc31

### ✨ Highlights

- **Submit to Lyssna** and **Resend for review** now check formatting first. Review the results and confirm before uploading, even when the check finds no issues.

## v1.6.0-140a21d

### ✨ Highlights

- In **TTML Creator**, open **Check formatting (beta)** beside Submit to see Lyssna's errors and warnings. You can pin or unpin it under **Settings > Shortcuts > Files**.
- Jump to a flagged line or apply a suggested correction that fits inside one word or syllable without changing its timing.
- Choose the clean or explicit recording and dispute eligible errors with an optional note for the reviewer. If formatting blocks a Creator upload, the report opens automatically.

## v1.6.0-85489fa

### ✨ Highlights

- Open **What's New > Sync queue** to browse requested songs, play linked Spotify tracks and claim a song for 24 hours. Manage your claims under **My claims**.
- In **TTML Creator > Genius**, choose **Fill missing English translations** to fill matching lines while keeping existing translations.

### ✍️ TTML Creator

- Signed-in users can fetch lyrics and romanizations through Lyssna. **Fix lyrics from Genius** sends draft lines to Lyssna for alignment.
- Uploading a new version of an open submission now refreshes **Sync feedback** and confirms when the submission was updated.

### 🔍 Reviewing

- Use **Compare TTML** to check a submission against Apple Music, an earlier version or a TTML file. See timing offsets, match percentages and line changes.
- Reviewers can mark high-quality Apple word syncs in the sync queue and undo marks in **Marked high quality**.
- Review warns you if Lyssna records a decision on a different revision.

## v1.6.0-9e5ed26

### ✨ Highlights

- **Approve with edits** now saves your corrections on the same submission before approval, with credit for your edits.
- Open **Version history** in Review to see who uploaded each version and when. While holding the review lock, you can replace, insert or remove a line and save a new version for review.

### 🔍 Reviewing

- The queue's activity icon now includes reviewer edits and line restorations. Submission details show which app sent the lyrics when available.
- Hover over the reviewer avatar in lyric credits to see how many times they approved, requested changes or rejected submissions for the song in total.

## v1.6.0-78cc01f

### ✨ Highlights

- **TTML Creator** can now resend edits to your pending submission for the same song, even if a reviewer hasn't clicked **Request changes**.

## v1.6.0-1fe8f0d

### ✨ Highlights

- TTML Creator and **Syllables** playback now suggest splits for common initials and numbered abbreviations, including **O/G**, **3/D**, **V/I/P** and **U./S./A.** Fast words stay whole.

## v1.6.0-901990b

### ✨ Highlights

- TTML Creator and playback now suggest more natural compound splits such as **slip/stream**, **main/stream**, **back/street** and **book/shelf**.

## v1.6.0-867328b

### ✨ Highlights

- **Open Genius in browser** now keeps your current TTML Creator view open and skips the prompt to paste lyrics.

## v1.6.0-7216368

### ✨ Highlights

- Type `:sob:` to insert 😭 in review comments, decision notes and **Sync Feedback** replies. Type a colon and two letters to see suggestions, then use the arrow keys and Enter or Tab to choose one.

## v1.6.0-8b3c122

### ✨ Highlights

- **Remember custom splits** in TTML Creator now saves only your changes. Accepting a suggested split keeps the word eligible for future dictionary updates.

## v1.6.0-5e1ac15

### ✨ Highlights

- Use **TTML Creator > Settings > Timing > Forget all splits** to restore default syllable suggestions on this device. Existing drafts stay unchanged.
- Creator and playback now keep "meow" whole by default.

## v1.6.0-34e52f5

### ✨ Highlights

- Long song titles in **Review** now stay on one line and end in ... when space runs out. Hover to see the full title.

## v1.6.0-5029c8f

### ✨ Highlights

- A small green speech bubble in **Review > Priority** and **Backlog** shows when a reviewer has already commented or made a decision on a submission.

## v1.6.0-10ff3dd

### ✨ Highlights

- **Written by** now shows songwriter credits from your **TTML Creator** draft in previews and after you close the editor.

## v1.6.0-92fa027

### ✨ Highlights

- **Syllables** now works with LRCLIB lyrics. Lyssna and Unison syncs keep their original syllables.

## v1.6.0-9917074

### ✨ Highlights

- **Syllables** now preserves community syncs, including Lyssna and Unison. Automatic splitting of existing word syncs only applies to Apple Music and lrc.red.

## v1.6.0-b008380

### ✨ Highlights

- Choose **Off**, **Words**, or **Syllables** for **Experimental word sync** under **Lyrics > Timing and scrolling**.
- In **Syllables** mode, enable **Auto split syllables on existing word syncs** to add syllables during playback. When applied, **(+ syllable splits)** replaces **(+ extra splits)** beside the provider.

## v1.6.0-503c2d2

### ✨ Highlights

- **Experimental word sync** now highlights syllables in line-synced and plain lyrics using TTML Creator's split guide and your saved splits. Fast words stay whole, and songs with existing word timing keep it.

## v1.6.0-1060cc7

### ✨ Highlights

- **TTML Creator** now splits words into syllables automatically in new drafts. Very fast words stay whole. Turn off **Auto-split new drafts** under **Settings > Timing** to split manually. Existing drafts stay unchanged.

## v1.6.0-bf9ec17

### ✨ Highlights

- **TTML Creator** now suggests **e/ver**, **wha/te/ver**, **up/loa/ding**, and 37 other revised splits that start syllables with a consonant where possible.

## v1.6.0-5215043

### ✨ Highlights

- **TTML Creator** now suggests fewer syllable splits for shorter words and keeps words under 240 ms whole. You can still split them manually.
- **Split all syllables** considers each word's timing, even when the same word appears at different speeds.
- Updated 289 default splits, including **ac/ross** and **eve/ry/thing**, and added **a/gain** to the dictionary.

## v1.6.0-c2ecba2

### ✨ Highlights

- **Spotify Tweaks > Playlists > Playlist cover art** now preloads covers when Spotify starts so they appear faster the first time you open **Add to playlist**.

## v1.6.0-3c8bf50

### ✨ Highlights

- Pale singer colors stand out more in playback, including on individual words. Vivid colors keep their existing glow.

## v1.6.0-65e1c7d

### ✨ Highlights

- Reduced one-pixel jumps in finished words while the rest of the line is still playing.

## v1.6.0-0152a9b

### ✨ Highlights

- Finished words now settle into their final position as movement ends, reducing the small jump several words later while the glow fades.

## v1.6.0-ccd3fe3

### ✨ Highlights

- With the **Lyssna** animator, finished words now settle at their normal height and size without bouncing while the rest of the line plays.

## v1.6.0-3b789c5

### ✨ Highlights

- Singer colors now fade smoothly back to normal playback as you move off an active line, reducing sudden brightness changes in the lettering.

## v1.6.0-cc6785b

### ✨ Highlights

- The word highlight and singer glow now fade back in together when you move off an active lyric, reducing flashes mid-word.

## v1.6.0-c37a7da

### ✨ Highlights

- Fixed a burst of intense singer color when you move the pointer off an active lyric or keep it there as the line ends.

## v1.6.0-2a243d3

### ✨ Highlights

- When you hover over an active line, the singer color now follows each letter's shape, including strokes that extend beyond the usual text area.

## v1.6.0-56cd8fa

### ✨ Highlights

- Hovering over an active lyric now gives each letter a softer, more even singer color. The glow fades quickly outside the lettering.

## v1.6.0-23af6d0

### ✨ Highlights

- Hovering over an active line now shows a wider singer-colored glow. The color fills each letter while the timing sweep stays visible.

## v1.6.0-c6fda96

### ✨ Highlights

- **Rainbow** now paints farther around tall and slanted characters. Song titles reserve extra room at both ends as the font size increases.

## v1.6.0-f4f6280

### ✨ Highlights

- Fixed **Rainbow** clipping the edges of slanted letters and numbers in song titles, artist names, and years.

## v1.6.0-6fb451a

### ✨ Highlights

- Hovering over an actively sung line now gives it a steady glow without white patches following individual letters. Word timing and movement continue during hover.

## v1.6.0-71c70d8

### ✨ Highlights

- Hovering over an active lyric now lights up the whole line more evenly, including line-synced lyrics. Bright singer colors have a slightly softer glow.

## v1.6.0-2d28e85

### ✨ Highlights

- Click **Add singer** in **TTML Creator** to see available singers. Suggestions narrow as you type and stay open for the next singer. The separate arrow is gone.

## v1.6.0-943e55a

### ✨ Highlights

- Fixed a brief white flash when a word started highlighting before its singer color appeared.
- In **TTML Creator**, **Add singer** now matches the singer boxes. Commas and "&" stay with the preceding singer when the list wraps.

## v1.6.0-eaaa7f0

### ✨ Highlights

- **TTML Creator** now opens the color picker below the singer list. Choose a preset, adjust the shade and hue, or paste a hex code. The pipette still opens your system color picker.

## v1.6.0-a0a61c5

### ✨ Highlights

- Click a section heading in **TTML Creator** and choose a color beside any singer or group. **Save section** applies that color throughout the song. Use the reset arrow to restore automatic colors.
- TTML exports carry custom colors as optional metadata. Lyssna reads them on import, and other players can ignore them.

## v1.6.0-c885d18

### ✨ Highlights

- **Use suggested Duet** now switches sides when the lead singer changes. The first Spotify artist always takes the main side. Background vocals stay with their lead, even when someone else sings them.
- To update a saved draft, choose **Genius > Apply suggested Duet**.

## v1.6.0-91b6dbb

### ✨ Highlights

- In **TTML Creator**, drag singer boxes to reorder a section or edit their names in place. **Add singer** suggests voices already used in the song and artists credited on Spotify.
- The final **&** separates the last two singers automatically. Shared vocals explicitly grouped by Genius stay in one box.
- Lyric previews and local TTML imports now keep voice assignments beyond the third singer.
- Selecting text in a dialog and releasing the mouse outside it no longer closes the dialog.

## v1.6.0-856b584

### ✨ Highlights

- In **TTML Creator**, click a word in any line to clear selected lines, words and spaces. The clicked word stays active for timing. This also works with split readings and spectrogram words.

## v1.6.0-3f215c3

### ✨ Highlights

- Click outside an open **TTML Creator** menu to close it and use the next control in one click. This works with Genius, Export, Add field and the word, line and section menus.

## v1.6.0-2daf73d

### ✨ Highlights

- **TTML Creator** now matches shortened Genius singer names to full Spotify credits when importing sections, including on first open.
- **Use suggested Duet** is on by default under **Settings > Vocals**. The first Spotify artist stays on the main side and the remaining artists alternate sides in credit order.
- For saved drafts, choose **Genius > Apply suggested Duet** to update singers and sides without replacing your lyrics or timings. You can undo the change.
- The **BG** and **v2** buttons now read **Background** and **Duet**.

## v1.6.0-6ace016

### ✨ Highlights

- **TTML Creator** keeps line and word singer assignments when you drag lyrics between sections. Missing singers join the end of the destination's singer list.

## v1.6.0-3a274e8

### ✨ Highlights

- **TTML Creator** skips undo steps for unchanged timings. Undo and redo also return you to the word or reading you timed.
- Click a word in the only selected line to deselect that line. Multi-line selections stay intact.
- Seek on the song waveform, spectrogram or ruler to clear selected lines, words, spaces and text.

## v1.6.0

### Lyssna Lyrics 1.6.0 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **TTML Creator** now follows the direction of each lyric line. Arabic, Hebrew and Persian lines start on the right, even in songs that switch languages.
- Make the editor your own in **TTML Creator settings > Shortcuts**. Choose from 34 toolbar buttons and use **Show all** beside Settings to reach unpinned tools. Keyboard shortcuts stay active.
- **Now Playing** brings fullscreen lyric motion and spacing to the sidebar. Words ease back into place as each line ends.
- **Visualiser** pulses with beats and vocals. When live audio is unavailable, it estimates the motion from Spotify's song data.

### 🎤 Lyrics

- With lyrics open, Lyssna can preload the next song in the last 10 seconds of playback. **Display uncurated lyrics** checks both Lyssna versions at once.
- Automatic selection waits for Lyssna before showing another source. If Lyssna and Unison both have word timing, Lyssna wins. If Lyssna only has line timing, Unison's word sync wins. Your manual song choices still take priority.
- **Highlighter** keeps letter waves on held syllables and **Apple Style** ripples while the pen draws.
- Opening words get the same animation lead as later words. Fixed jitter in previous lines at some zoom levels.
- Lyrics, song titles, artists and release years adapt to your display, including when you move Spotify between monitors. Spotify zoom and **Lyric text size** work independently.

### ✍️ TTML Creator

- Right-click a line to choose **Auto direction**, **Left to right** or **Right to left**. Line numbers, controls, arrow keys and drag markers follow the direction. Your draft remembers it. Timeline and export order stay unchanged.
- **Log pitch** spaces octaves evenly and **Log volume** shows intensity in decibels. Both start on for loaded and recorded audio. Switch either off without recording again. Spectrogram exports use your saved scales and gain.
- The waveform fills the space beside Spotify's song details, leaving the Like button accessible. On narrow playbars, hover for precise times and recording progress, or click the speed button for a larger slider.
- Retina Macs fit more lyric rows and a longer stretch of the timeline. Spotify zoom still adjusts the editor.
- Leaving the editor shows your draft immediately. Resetting to the source clears the previous preview. You can also clear the zero in **Shift** before entering a new value.

### 🎧 Recording

- **Share Spotify audio** no longer flashes color bars. Choose Spotify in the picker because Lyssna records the audio you select. If playback advances for 8 seconds without an audio signal, sharing stops and Lyssna prompts you to try again.
- **Saved audio** shows recording progress beside the waveform even when **Auto Record** is off.

### ⚡ Performance

- Long songs keep fewer offscreen words and pen strokes in memory. Lyssna releases unused artwork and audio analysis sooner when you switch songs. Letter waves and scrolling keep your selected frame rate.
- **Reduce idle graphics layers** is on by default under **Settings > Spotify Tweaks > Enhance Spotify Performance > Manage**. Spotify can free graphics memory while buttons and artwork are idle.
- With **Disable Peek** on, closing Now Playing unloads its lyrics and background and pauses hidden Canvas videos.

### 🔍 Reviewing and fixes

- **Approve with edits** recognizes saved corrections after a Spotify reload. If the draft changes during approval, the review panel asks you to check the latest edits.
- **Review submissions** stays beside the notification bell when Spotify's update button appears.

## v1.5.3-d247669

### ✨ Highlights

- The first word of each line now gets the same animation lead as the rest of the line during Lyssna playback. Saved timings and scrolling stay unchanged.

## v1.5.3-5a9e1ef

### ✨ Highlights

- In **TTML Creator**, you can now clear the zero in **Shift** before entering a new timing adjustment for selected lines.

## v1.5.3-3e8979e

### ✨ Highlights

- **TTML Creator settings > Shortcuts** fits up to three toggles per row, with more space for longer labels and a single column on narrow screens.

## v1.5.3-d291f54

### ✨ Highlights

- Leaving **TTML Creator** now shows your draft immediately without waiting for lyric sources or flashing loading bars.
- Resetting to the original lyrics clears the previous draft preview.

## v1.5.3-99ce875

### ✨ Highlights

- **Log pitch** spaces octaves evenly. **Log volume** shows intensity in decibels. Both start on for loaded and recorded audio. Switch either off in the TTML Creator spectrogram without recording again.
- Choose which toolbar buttons stay visible in **TTML Creator settings > Shortcuts**. Use **Show all** beside Settings to reach unpinned buttons without changing your layout.

### ✍️ TTML Creator

- Spectrogram exports use your saved pitch scale, volume scale and gain.

### 🛠️ Fixes

- Lyssna can restore your sign-in from a local backup if the saved session goes missing.

## v1.5.3-592709b

### ✨ Highlights

- Automatic selection waits for Lyssna and prefers its word sync over Unison's. If Lyssna only has line timing, Unison's word sync wins again.
- Lyrics now follow a replacement Lyssna lookup when a refresh interrupts loading.

## v1.5.3-9f98a73

### ✨ Highlights

- Automatic lyrics now wait for Lyssna before showing a fallback. A word-timed Unison sync no longer replaces a line-timed Lyssna sync.

## v1.5.3-20f7e6c

### ✨ Highlights

- Fixed a jitter that could make previous lines shift while following lyrics at certain zoom levels.

## v1.5.3-d2865db

### ✨ Highlights

- Long songs keep fewer offscreen words and Highlighter strokes in memory. Active vocals and overlapping lines stay animated.
- Lyssna keeps fewer copies of saved lyrics in RAM while retaining the same offline cache.

## v1.5.3-e4bcc21

### ✨ Highlights

- **Visualiser** now pulses with beats and vocal timing. When audio is unavailable, it estimates motion from the song data Spotify provides.
- Visualiser uses a smaller drawing buffer on large screens and releases it after playback pauses or the window is hidden.
- Romanization and recording analysis release idle memory sooner.

## v1.5.3-df8af6f

### ✨ Highlights

- Highlighter now shows the Animator's letter waves on held syllables and supports Apple Style ripples while the pen draws.

## v1.5.3-9241172

### ✨ Highlights

- Space Gravity skips pen updates when Highlighter is off. Turn it on for the same animated strokes and enable links to connect floating words.

## v1.5.3-f162f57

### ✨ Highlights

- Highlighter now changes the text tint once per syllable and reuses unchanged stroke styles to reduce work during playback.

## v1.5.3-2b87e12

### ✨ Highlights

- Highlighter updates the ink on active lines directly, keeping the pen moving smoothly with less work per frame.
- Loading screens and untimed lyrics check playback less often. The pop-out progress bar now follows the same refresh rate as fullscreen.

## v1.5.3-27dbcb5

### ✨ Highlights

- Synced lyrics prepare graphics layers for words as they approach their cue and release them as motion settles. Letter waves and scrolling keep their usual speed.
- Animated backgrounds draw at a smaller resolution and sample video colors less often. Foreground videos keep their original quality and playback speed.

## v1.5.3-adf85f3

### ✨ Highlights

- Lyssna releases unused lyrics and animated covers sooner and keeps less audio analysis in memory as you switch songs.
- On high-refresh displays, ordinary words need fewer redraws as they fill. Letter waves and scrolling keep their usual speed.

## v1.5.3-4afbbbd

### ✨ Highlights

- Instrumental countdowns now animate the three dots independently, reducing work during breaks in synced lyrics.
- Singer colors fade with fewer updates after a line ends. Letter waves and scrolling keep their usual speed.

## v1.5.3-0d23819

### ✨ Highlights

- Lyssna builds animated words and letters as lines approach the screen, including while a faster lyric source is showing during song changes.
- Playback reuses animation data and updates singer color fades up to 60 times per second. Letter waves and scrolling keep their usual frame rate.

## v1.5.3-aab54d0

### ✨ Highlights

- Lyssna now reuses preloaded lyrics when Spotify's queue and player disagree on the song length by 1 ms, avoiding a second lookup at playback.

## v1.5.3-623a8da

### ✨ Highlights

- Synced lyrics can appear sooner while slower sources finish loading. Your source order and saved song choices still decide the final version.
- With lyrics open, Lyssna can preload the next queued song during the last 10 seconds of playback.
- **Display uncurated lyrics** now checks both Lyssna versions at the same time.

## v1.5.3-6e03465

### ✨ Highlights

- Lyrics do less work as words settle and singer colors fade. Active letter waves still follow your selected frame rate.
- Automatic scrolling skips repeated updates at the same pixel position.

## v1.5.3-267038b

### ✨ Highlights

- With **Spotify Tweaks > Disable Peek** on, closing Now Playing unloads the lyrics preview and its animated background, stops loading artist photos, and pauses hidden Spotify Canvas loops. Reopen the panel to bring them back.
- Opening the main lyrics view or popout also releases the sidebar lyrics preview.

## v1.5.3-cf6f6a5

### ✨ Highlights

- **Reduce idle graphics layers** is on by default. Spotify can release layers when buttons are idle and artwork finishes fading in. Hover effects and lyric animations stay enabled.
- Find the switch in **Spotify Tweaks > Enhance Spotify Performance > Manage**.

## v1.5.3-7fbf528

### ✨ Highlights

- **Letter waves** on held words get individual graphics layers while they move on Windows and Linux, helping them keep up with high refresh rates.
- **Lyrics** simplify distant lines, spend less work on glow and highlighting, and skip drawing the Spotify page behind them.
- **Animated covers** share video playback between the sidebar and playbar. Spotify Canvas loads in smaller batches and pauses when Spotify is hidden.

## v1.5.3-1765519

### ✨ Highlights

- **Lyrics** reuse unchanged lines and skip effects on distant words. Visible syllables get extra graphics support while they move and settle on Windows and Linux.
- **Rainbow lyrics** release letter colors and positions as lines scroll away.
- **Fullscreen and cinema** update the seek bar separately and stop drawing hidden animated covers and the Now Playing background until you return.

## v1.5.3-2c086eb

### ✨ Highlights

- **Lyrics** request fewer graphics layers and skip transitions on distant lines in the main view and Now Playing sidebar.
- **Animated covers** now draw at the size needed on screen and keep fewer videos in memory. Closing lyrics also releases background graphics resources sooner.

## v1.5.3-b016d9e

### ✨ Highlights

- **Diagnostic logging** now checks lyric blur and font size only when you export a log. Keep the affected lyrics open during export.
- **TTML Creator** keeps timing measurements and missed key reports while skipping extra checks on focus, shortcuts and cursor movement.

## v1.5.3-84b28a3

### ✨ Highlights

- **Now Playing View** now matches fullscreen lyric motion and letter spacing. Synced lines ease in and out of focus in both the preview and expanded sidebar where blur is enabled.

## v1.5.3-136a962

### ✨ Highlights

- **Now Playing View** eases words back into place after a line ends to reduce visible bounce. In Simple mode, finished words also glide back to their resting height.

## v1.5.3-8a61f1f

### ✨ Highlights

- **TTML Creator** now puts line numbers and playback indicators on the right of right-to-left rows, with timestamps and line controls on the left.

## v1.5.3-77734a3

### ✨ Highlights

- **Now Playing View** and other lyric views ignore unusually small window measurements that could make lyrics appear huge. Lyric size refreshes when you return to Spotify.

## v1.5.3-f785197

### ✨ Highlights

- **TTML Creator** automatically lays out Arabic, Hebrew, Persian and other supported right-to-left lines from the right. Arrow keys and drag markers follow the row direction.
- Right-click a line to choose **Auto direction**, **Left to right** or **Right to left**. Your draft remembers the choice. The timeline and TTML exports keep their original timing order.

## v1.5.3-027967a

### ✨ Highlights

- **Review submissions** stays immediately after the notification bell when Spotify shows or hides its update button.

## v1.5.3-97f5a06

### ✨ Highlights

- **Song titles, artists and release years** now follow the same display scaling as lyrics, including on Retina Macs. The lyric size slider still adjusts lyrics independently.

## v1.5.3-a7bb1b9

### ✨ Highlights

- **TTML Creator** now uses 75% of its original size on 2x Retina Macs, making controls and lyrics easier to read while keeping extra rows visible.

## v1.5.3-faa612c

### ✨ Highlights

- **TTML Creator** now fits more lyric rows and a longer stretch of the timeline on Retina Macs. Spotify's zoom controls still adjust the editor size.

## v1.5.3-a914f5c

### ✨ Highlights

- **Reviewing** shows both **Approve** and **Approve with edits** again. Saved edits still enable the correct button after Spotify reloads.

## v1.5.3-4774d57

### ✨ Highlights

- **Reviewing** now recognizes saved Creator corrections after Spotify reloads. When your draft changes the current submission revision, **Approve with edits** is available without reopening Creator.
- If the draft changes while you approve, the review panel asks you to check the latest edits first.

## v1.5.3-65f1688

### ✨ Highlights

- **TTML Creator** leaves room for Spotify's cover, song title, artist, and Like button before the timeline starts. The inline **Playback speed** slider is shorter again.

## v1.5.3-b4f0a61

### ✨ Highlights

- **TTML Creator** uses the empty space after the song details for the timeline, leaving more room for the waveform, full timestamps, and playback speed. The play button stays centered.

## v1.5.3-2dea0fc

### ✨ Highlights

- In **TTML Creator**, the waveform now starts beside the song details and fills the available space. The **Playback speed** slider is wider for finer adjustments.
- When space runs low, hover over the waveform for milliseconds or the **Saved audio** ring for the exact percentage. Click the speed button to open a larger slider when the inline slider no longer fits.

## v1.5.3-622fbda

### ✨ Highlights

- **Lyric text size** now adapts to your display on every platform. The default stays at 36, with larger lyrics on MacBook screens than in the previous Canary. Spotify zoom is handled separately.

## v1.5.3-97c0c64

### ✨ Highlights

- On macOS, lyrics return to the smaller Retina size and stay consistent as you zoom Spotify in or out. Use **Lyric text size** to adjust lyrics independently.

## v1.5.3-0b54166

### ✨ Highlights

- On macOS, Retina displays no longer shrink lyrics in the main view, Now Playing, TTML Creator preview, or pop-out. Your **Lyric text size** setting stays the same.

## v1.5.3-f7f3714

### ✨ Highlights

- **Share Spotify audio** no longer flashes color bars or checks the window or tab's identity. Choose Spotify in the picker because Lyssna records audio from the window or tab you select.
- If playback advances for 8 seconds without a signal, Lyssna stops sharing and asks you to share again with audio enabled. Paused playback and muted Spotify volume don't count.

## v1.5.3-05e7418

### ✨ Highlights

- On macOS, lyrics adjust to your display's pixel density, including when you move Spotify or the lyrics pop-out between displays.
- **TTML Creator** shows the current song's **Saved audio** percentage beside the waveform even when **Auto Record** is off.

### 🛠️ Fixes

- **TTML Creator** leaves space between playback controls and the waveform on shorter Spotify playbars.

## v1.5.3

### Lyssna Lyrics 1.5.3 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- In **TTML Creator**, choose **Forget split** in the **Split word** dialog to clear a saved split for that word and restore the automatic suggestion.
- Persian and other Arabic-script words now lift and scale as a whole while individual syllables highlight in time.
- **Romanization** is pinned by default on new installs and previously empty toolbars. Look for the 文/A icon for **Romanization** and the globe speech bubble for **Translations**.
- The **What's New** bell combines Spotify releases and unread Lyssna notifications. Its badge turns blue when new releases are waiting.

### 🎤 Lyrics

- Lyrics and **TTML Creator** now include **Vazirmatn** for Arabic and Persian. Mixed-language lyrics keep your custom font wherever it supports the text.
- Unsynced lyrics and section headings stay sharp as you scroll, even with **Experimental word sync** off.
- Apple Music lyric matching now uses track length to distinguish recordings of the same song.
- If a font is unavailable, the toolbar keeps your previous font without expanding. Font errors still appear in **Settings**.

### ✍️ TTML Creator and recording

- Improved playback when you pause and resume quickly to prevent Spotify's original audio from playing over slowed audio.
- Under **Settings > Tools > Auto Record**, choose **Off** to disable automatic recording, **On** to record while sharing Spotify audio, or **Prompt** to also ask for sharing at startup.
- The sharing prompt sits higher above the playbar, hides during update notices and stays dismissed after a successful share.
- Lyssna controls playback and volume only when this computer is the active Spotify device. Switching devices stops manual and automatic recording. Select **This computer** in Spotify and share audio again to resume.
- **Wrapped** now asks you to select this computer before playback instead of transferring it automatically.

### ⚙️ Settings and fixes

- **Reset all settings** now clears more Creator preferences, including spectrogram zoom and gain, plus remembered sidebar locations.
- **Reset all Lyssna data** now clears cached playlist folders and continues cleanup and sign-out if one step fails.
- With **Diagnostic logging** on, **Settings > Tools > Export log** includes lyric timing and blur measurements. These measurements exclude lyric text and track IDs.

## v1.5.2-2b49b1b

### ✨ Highlights

- In **TTML Creator**, choose **Forget split** in the **Split word** dialog to clear a saved split for that word and restore the automatic suggestion.

## v1.5.2-41337a5

### ✨ Highlights

- If a font is unavailable, the lyrics toolbar keeps your previous font without expanding to show an error. You can still see font errors in **Settings**.

## v1.5.2-e10123b

### ✨ Highlights

- Restored the previous layout and duet alignment for Persian and other right-to-left lyrics. TTML Creator no longer adds text direction tags when saving lyrics.

## v1.5.2-42d06d2

### ✨ Highlights

- Songs with right-to-left lyrics on at least half of the lead lines now place the main singer on the right and other singers on the left automatically.

## v1.5.2-89136b8

### ✨ Highlights

- Look for the globe speech bubble on the lyrics toolbar to open **Translations**. **Romanization** keeps its 文/A icon.

## v1.5.2-d79dd02

### ✨ Highlights

- **Romanization** has its original 文/A toolbar icon again and stays pinned by default.

## v1.5.2-39892c9

### ✨ Highlights

- **Romanization** is now pinned by default on new installs and previously empty toolbars. Look for the Latin A with sound waves. **Translations** keeps its two-language icon.
- To unpin **Romanization**, go to **Settings > Lyrics > Language** and click the pin beside **Show romanized lyrics**.

## v1.5.2-a5dedd5

### ✨ Highlights

- **Settings > Tools > Export log** now includes lyric timing and blur measurements when **Diagnostic logging** is on. These measurements exclude lyric text and track IDs.

## v1.5.2-d38671a

### ✨ Highlights

- Unsynced lyrics and section headings now stay sharp as you scroll, even with **Experimental word sync** turned off.

## v1.5.2-ac8e9db

### ✨ Highlights

- Lyrics and **TTML Creator** now include **Vazirmatn** for Arabic and Persian text. English keeps its existing font, and supported characters still use your custom lyrics font.

## v1.5.2-72dcfa5

### ✨ Highlights

- Mixed-language lyrics keep your **Lyrics font** wherever it supports the text. English words in Persian songs no longer switch to the default font when lyrics load.

## v1.5.2-6a66f29

### ✨ Highlights

- Persian and other Arabic-script lyrics now lift and scale as whole words while individual syllables highlight in time.
- **TTML Creator** now guards against Spotify playing over slowed audio when you pause and resume quickly.

## v1.5.2-5bbdbda

### ✨ Highlights

- The **What's New** bell now adds new Spotify releases to your unread Lyssna count. The badge turns blue when releases are waiting and replaces Spotify's separate dot.

## v1.5.2-e3f570b

### ✨ Highlights

- Choose **Off**, **On**, or **Prompt** under **Settings > Tools > Auto Record**. **On** records while you share Spotify audio. **Prompt** also asks you to share at startup.
- The sharing prompt sits higher above the playbar, hides during update notices and stays dismissed after a successful share.

## v1.5.2-5e36742

### ✨ Highlights

- **TTML Creator** and other Lyssna controls only change Spotify playback and volume when this computer is the active device.
- **Auto Record** and manual recording stop when you switch devices. Select **This computer** in Spotify and share audio again to resume recording.
- **Wrapped** now asks you to select this computer instead of moving playback automatically.

## v1.5.2-48f6fb2

### ✨ Highlights

- **Settings > Advanced > Reset all settings** now resets more TTML Creator controls, including spectrogram zoom and gain, and clears remembered sidebar locations.
- **Reset all Lyssna data** now clears cached playlist folders and continues signing you out and clearing other data if one storage cleanup fails.
- Lyric lookups now use track length to help match Apple lyrics when recordings have multiple versions.

## v1.5.2

### Lyssna Lyrics 1.5.2 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Unison** joins the default lyric sources after **Apple Music**. Lyssna now picks word sync ahead of line sync and plain lyrics. Your source order breaks ties between results with the same timing.
- **Romanization and translations** each offer **Off**, **Inline**, and **Replace** under **Settings > Lyrics > Language**. Pin either control to the lyrics toolbar.
- **Calibrate Offset** helps account for wireless headphone delay and late taps. Open it next to **Offset** in Creator, then click **Start** or press **Space**. Tap to the 10-second metronome and see the offset saved for your next sync. The result also points to **Lyric timing offset** for adjusting what you see during playback.

### 🎤 Lyrics

- Unison credits show **Submitted by:** on a separate line with the submitter's avatar when available. Click their name for their stats, badges, and recent submissions. Pick a submission with a Spotify match to play it.
- Creator keeps Unison syncs out of drafts.
- Translations follow the lyric timing, with supplied or estimated word timing when available. Font matching uses the original lead lyrics.
- **Rainbow lyrics** animate as a continuous gradient across visible words. The colors extend to the glow, song details, sections, singers, and credits. Options inside the lyrics toolbar pill are rounded again.
- The viewer briefly waits for better-timed lyrics before showing a provisional result. Short rewinds hold the scroll position, and forward playback keeps centering the active line.

### ✍️ TTML Creator

- Timing shortcuts use the original keypress, including while you audition words. Creator warns if it misses a press. The editor follows you to the next line as you sync, and the spectrogram opens at the current playback position.
- Live word highlights and the spectrogram playhead follow **Tap offset**. Right-click a timed word in the spectrogram to hear its saved range. You can clear the offset field to type a negative value and press **Enter** to return to timing shortcuts.
- **Find BPM** and **Auto Detect BPM** handle doubled and quadrupled tempo estimates. BPM labels round to a whole number while the grid and editable value keep their precision.
- **Romanization display** offers **Off**, **Inline**, and **Replace** in the editor. Inline and Replace show readings and lock text edits while you sync. Your TTML keeps its original text.
- Filter **Section name** suggestions as you type or choose one with the arrow keys. Names such as **PreChorus**, **PostChorus**, and **PreDrop** gain their hyphens automatically.
- Right-click adjacent words and choose **Remove spaces** to join their text while keeping each segment's timing. Moving words between lines removes trailing commas from affected lines.
- Double-click a word to edit with the cursor at the end. Click the blank space after the words to select a line. Clicking an edit field preserves your selection.
- **Predictive word after pause** starts off. To show **Fix "ing" splits**, enable it under **Creator Settings > Experimental**.
- Spectrogram toolbar labels collapse one at a time as space runs out. **Skip if 100%** starts off each time you share Spotify audio.
- Creator diagnostics capture when timing taps arrive, what the playback clock reads, and which timestamps are saved. Calibration also records its beat and tap timing.

### 🔍 Reviewing

- **Reviewer mode** shows section headings and singer colors while respecting your timing offsets, romanization, and translation settings.
- In a preview, choose **Submitted Lyrics** to compare edits with the submission. **Reset to Submitted Lyrics** restores the submitted text and timings in Creator and supports Undo. Preview controls line up with Spotify's playback controls.
- Approvals, change requests, and rejections use the same confirmation popup and confetti as submissions. Confetti respects reduced motion.

### ⚙️ Settings and performance

- **New** and **Updated** badges mark settings and sources that changed since your last version. Tabs and submenu entries show where unread changes are. Click a badge or right-click its tab and choose **Mark as seen**. Unread badges clear 24 hours after you open the tab. Fresh installs start without badges.
- **Load Marketplace catalog on demand** starts on under **Spotify Tweaks > Enhance Spotify Performance > Manage**. Marketplace loads its catalog when opened and searches it locally as you type. If the shared catalog is unavailable, scrolling loads up to 20 repository manifests at a time.
- Editable slider values, including **Lyric timing offset**, appear in input boxes.

### 🎁 Spotify Wrapped

- Spotify device controls and menus appear above Wrapped. Stories fit shorter windows, rankings hold their size as lyrics load, and **Top Albums** shows the featured album beside the ranking. The recap cards screen collapses lyrics into a song panel.
- **Your Top Songs** loads the playlist cover and confirms when the playlist is saved. Your top playlist rankings use higher-resolution covers when Spotify has them.
- Use a short drag or two-finger swipe to dismiss album covers and artist cards. Secondary-click on a deck to go back a story. Drag around **Listening Place** without advancing the story.
- **Listening Age** fits its result in shorter windows. Answer labels stay on one line, including the selected answer with its checkmark.
- Artist greetings can use software playback when native video decoding is unavailable.

## v1.5.1-7a0b411

### 🎁 Spotify Wrapped

- Album covers and artist cards respond to shorter trackpad swipes over the whole deck. Secondary-click on the deck goes back a story.

## v1.5.1-07ebfd2

### 🎁 Spotify Wrapped

- Listening Age answer labels stay on one line, including the selected answer with its checkmark.

## v1.5.1-46a779c

### 🎁 Spotify Wrapped

- Listening Age prepares the reveal track during the intro so Spotify can start it when the result appears.

## v1.5.1-57ae176

### 🎁 Spotify Wrapped

- Listening Age plays the reveal song through Spotify when Lyssna receives the track from the API.

## v1.5.1-914eb74

### 🎁 Spotify Wrapped

- When Spotify provides a Listening Age reveal preview, it plays once when the result appears and stops when you leave the story.

## v1.5.1-1315f1a

### 🎁 Spotify Wrapped

- Top playlist rankings use higher-resolution cover art when Spotify has it.
- **Your Top Songs** saves through Spotify's playlist library and confirms the save before showing **Added to Your Library**.

## v1.5.1-b20fb5b

### 🎁 Spotify Wrapped

- On the recap cards screen, lyrics slide away and leave the song panel visible.
- Listening Age fits in shorter windows and stops the intro music when the result appears.
- Right-side artwork and rankings keep their size as lyrics load. **Top Albums** features the top album again on desktop.
- **Your Top Songs** uses the saved playlist cover from Spotify.
- Album covers and artist cards dismiss with a shorter drag or two-finger swipe.

## v1.5.1-7c229c3

### 🎁 Spotify Wrapped

- Spotify playback popups and menus appear above Wrapped.
- Lyrics have their own space below stories. Shorter windows use more compact layouts, and recap cards keep a consistent lyrics panel width.
- Wrapped can look up missing playlist covers through Spotify and retry when a cover image fails.
- Two-finger swipes dismiss album covers and artist cards. Swipe or drag to look around Listening Place without advancing the story.
- Artist greetings can use software playback when the native video decoder is unavailable.

## v1.5.1-de2907e

### 🔍 Reviewing

- Requesting changes or rejecting a submission now shows the same confirmation popup and confetti as approving one. Confetti respects reduced motion.

## v1.5.1-3a78288

### ✍️ TTML Creator

- Draft and review preview controls line up with Spotify's Play/Pause button when the playback bar is visible.

## v1.5.1-101158a

### 🎤 Lyrics

- Unison profiles use a blurred backdrop across the sheet. Click a submission row to play its Spotify match and close the sheet.
- The lyrics viewer briefly holds provisional lyrics while other sources check for better timing.

## v1.5.1-dae26cf

### ✍️ TTML Creator

- The editor centers the next lyric line as soon as your timing taps advance to it.

## v1.5.1-fc492fb

### 🎤 Lyrics

- Unison profile sheets now show a compact curator card with featured badge art and an artwork grid for recent submissions.

## v1.5.1-e956ce1

### 🎤 Lyrics

- Unison profiles in Spotify show curator rank, level progress, stats, featured badges, and recent submissions. **Open in browser** uses the curator's public handle when available.

## v1.5.1-30390dd

### 🎤 Lyrics

- Click an Unison submitter in the lyrics footer to preview their profile in Spotify. The preview links to their full profile and the song's lyrics on Unison.

## v1.5.1-c22eac9

### ⚙️ Settings

- **Load Marketplace catalog on demand** downloads one compressed catalog when Marketplace opens. Search the downloaded extensions, themes, apps, and snippets locally as you type.

## v1.5.1-5fe71cd

### ⚙️ Settings

- Submenu entry rows show **New**, **Updated**, or **New/Updated** when they contain unread settings. The entry badge clears when all settings inside are seen.

## v1.5.1-5ca3ae3

### 🎤 Lyrics

- **Rainbow lyrics** now colors the lyric glow, song title, artists, release year, section names, singers, and credits.
- Options inside the lyrics toolbar pill are rounded again.

## v1.5.1-f182110

### ⚙️ Settings

- With **Load Marketplace catalog on demand** enabled, the next batch loads automatically when the bottom of the list comes into view. Each batch still looks up at most 20 repository manifests.

## v1.5.1-7121d67

### ⚙️ Settings

- **Load Marketplace catalog on demand** fetches up to 20 repository manifests per batch. Scroll to the bottom or choose **Load more** for the next batch.

## v1.5.1-0b85124

### 🎤 Lyrics

- **Rainbow lyrics** flow in a continuous gradient across words and animate only visible lines to reduce lag.

### ⚙️ Settings

- **Spotify Tweaks > Enhance Spotify Performance > Manage** has a default-on option to wait until Marketplace opens before loading its catalog. Installed themes and extensions still start normally.
- **New** and **Updated** badges clear 24 hours after you first open their settings tab. Hover over the clock badge to see when it clears.

## v1.5.1-abd5a35

### ⚙️ Settings

- Right-click a highlighted Settings tab and choose **Mark as seen** to clear all badges in that category. Tabs with no unread badges use Spotify's usual right-click menu.
- Settings that have changed can show an **Updated** badge. Newly added settings and sources use **New**.

## v1.5.1-b541973

### ⚙️ Settings

- Click or tap a **New** badge to mark it as seen. Category icons stay green until you've cleared every badge in that category.
- **Unison** has a **New** badge under **Settings > Sources > Source priority** for users upgrading to this build.

## v1.5.1-485b599

### 🔍 Reviewing

- Approving a review shows the same confirmation popup and confetti as a published submission.

## v1.5.1-fef7919

### 🔍 Reviewing

- Choose **Submitted Lyrics** in a review preview to compare your edits with the submission. In Creator, **Reset to Submitted Lyrics** restores the submitted text and timing, with Undo available.

### ✍️ TTML Creator

- Removed the **Return to Spotify playback** button above the editor when using a saved recording. Playback returns to Spotify automatically when you leave the editor.

### ⚙️ Settings

- Romanization, translations, and Romaji each have their own row under **Settings > Lyrics > Language**.

## v1.5.1-3a917bf

### ✍️ TTML Creator

- Choose **Off**, **Inline**, or **Replace** for the editor's **Romanization display**. The display keeps the original TTML text and locks editing while you work on timing.
- Spectrogram toolbar labels collapse one at a time from left to right as space runs out.

### ⚙️ Settings

- **New** badges mark settings added or changed since your last build. Hover over a setting to clear its badge. Fresh installs start without badges.

## v1.5.1-3f41829

### 🎤 Lyrics

- Choose **Off**, **Inline**, or **Replace** for romanization and translations under **Settings > Lyrics > Language**. Pin either menu to the lyrics toolbar.
- Translations follow the line timing and use supplied or estimated word timing when available.

### 🔍 Reviewing

- Review previews respect your romanization and translation settings. Automatic translation can use text from the submitted revision.

## v1.5.1-4edfb02

### ✍️ TTML Creator

- The **Section name** dropdown works like the font picker. Type to filter suggestions or use the arrow keys to choose one.
- Section tags such as **PreChorus**, **PostChorus**, and **PreDrop** automatically get their hyphens.
- Moving words between lines removes commas at the ends of the affected lines.

## v1.5.1-725fc23

### 🎤 Lyrics

- The lyrics viewer holds its scroll position through a short rewind, then keeps centering the lyrics as playback moves forward.

## v1.5.1-4fe74a2

### ✍️ TTML Creator

- When you double-click a word to edit it, the text cursor starts at the end of the word.

## v1.5.1-4de4e19

### ✍️ TTML Creator

- Press **Enter** in the **Offset** field to return to timing shortcuts.

## v1.5.1-1a4c83f

### ⚙️ Settings

- Editable slider values now appear in input boxes, including **Lyric timing offset**.

### ✍️ TTML Creator

- Open calibration whenever you need it with **Calibrate Offset**. It no longer pops up on first launch.

## v1.5.1-d7474ea

### 🛠️ Fixes

- In **TTML Creator**, clear the **Offset** field and type a negative value without a zero appearing.

## v1.5.1-7c6dea8

### 🛠️ Fixes

- In **TTML Creator**, click the blank space after the words to select a line. Clicking an edit field keeps your selected lines.

## v1.5.1-f8fa80e

### 🛠️ Fixes

- **Calibrate Offset** treats the first two clicks as a warm-up and leaves unusually early or late taps out of the result. The result also points to **Lyric timing offset** for adjusting the display.
- **Skip if 100%** starts off each time you share Spotify audio.

## v1.5.1-f54e7bf

### 🛠️ Fixes

- **TTML Creator** skips Unison when loading lyrics for a draft, even when Unison is selected for playback.

## v1.5.1-6b841d1

### 🛠️ Fixes

- The Unison credit now reads **Submitted by:**.

## v1.5.1-a4626d5

### ✨ Highlights

- **Best available sync** picks word-synced lyrics ahead of line-synced lyrics and plain text. Source order breaks ties.
- **Unison** shows **Submitted by** on its own line, with the submitter's profile picture when available. Credit links dim on hover.

## v1.5.1-4cf40dc

### ✨ Highlights

- **Unison** is enabled after **Apple Music** in the default lyric source order. Its lyrics footer links to the Unison song page and the submitter's profile.

## v1.5.1-c7fc0f5

### ✨ Highlights

- **Find BPM** and **Auto Detect BPM** now use the same subdivision correction. **Find BPM** also offers a half-speed grid when the audio supports it.
- BPM labels round to the nearest whole number. The beat grid and editable BPM field keep their full precision.

## v1.5.1-f8ca40e

### ✨ Highlights

- Lyrics font matching checks only the original lead lyrics, so enabling translations or romanization keeps the same font choice.

## v1.5.1-cba0051

### ✨ Highlights

- **Reviewer mode** uses your global and per-song lyric timing offsets.
- Select adjacent words in Creator or the spectrogram, then right-click and choose **Remove spaces**. Each segment keeps its own timing.

## v1.5.1-f26857a

### ✨ Highlights

- Creator's live word highlights and spectrogram playhead follow your **Tap offset** during playback. Right-click a spectrogram word to hear its exact saved range.

## v1.5.1-5436282

### ✨ Highlights

- **Auto Detect BPM** uses Spotify's beat grid when recorded or imported audio matches a subdivision of the song's tempo. This puts Charlie Puth's "Charlie Be Quiet!" at about 95 BPM.

## v1.5.1-6179c7a

### ✨ Highlights

- **Reviewer mode** turns **Sections and singers** on to show section headings, singer names, and singer colors.

## v1.5.1-01b450b

### ✨ Highlights

- **Creator diagnostics** now report when timing taps reached the editor, what the playback clock read, and which timestamps were saved. **Calibrate Offset** also logs its beat and tap timing to help trace sync issues.

## v1.5.1-2037732

### ✨ Highlights

- **Calibrate Offset** now measures taps using the same playback timing as captured replay and imported audio.
- The **spectrogram** brings the playhead into view when Creator opens, even if the saved view was scrolled elsewhere.
- Timing shortcuts use the original keypress, including during word auditions. If Creator misses the press, it warns you instead of marking a late timestamp on release.
- **Predictive word after pause** starts off. Turn it on under **Creator Settings > Timing** to let **Start word** move earlier after a gap.

## v1.5.1-d3c2f27

### ✨ Highlights

- **Calibrate Offset** explains how wireless headphones and reaction time can delay taps. Click **Start** or press **Space**. After 10 seconds, a popup shows the offset saved for future taps.
- **Fix "ing" splits** is off by default. Enable it under **Creator Settings > Experimental** to show the button in the editor.

## v1.5.1-fcef970

### ✨ Highlights

- **Calibrate Offset** opens the first time you sync lyrics in Creator. Tap along to a 10-second metronome to save a correction for future taps, or select **Skip**. Reopen it next to **Offset** in the sync toolbar.

## v1.5.1

### Lyssna Lyrics 1.5.1 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Auto Detect BPM** is on by default. When Creator opens, it adds a beat grid from the best tempo match in recorded or imported audio, or from Spotify when its tempo is available. Saved grids stay in place. Snapping and the metronome have their own controls.
- **Approve with edits** can apply matching lyric, section, and vocal changes from your song draft while keeping the submission's timings. Open the submission in Creator to make timing edits.
- **Sections and singers** now offers **Off**, **Only colors**, and **On** under **Settings > Lyrics > Line layout**. **Only colors** keeps singer colors and hides section headings and singer names. **On** is the default.

### 🎤 Lyrics

- Singer colors fade out over half a second after each sung line. Instrumental countdown dots sit below the heading when a break leads into a new section.
- Lyssna looks up lyrics by Spotify track ID and ISRC, then follows your enabled sources and their priority when choosing which sync to show.

### ✍️ TTML Creator

- Paste headings such as `pre-chorus`, `chorus`, and `verse` on their own lines. Creator recognizes them with any capitalization, with or without brackets.
- Drag a section heading to move it on its own. Hold **Shift** to move the whole section. Deleting the first lyric moves the heading to the next line, and an empty section keeps its heading. Duplicating a lyric leaves the heading in place.
- Singer names and words use the lyrics view's colors in **Write** and **Sync**. Color-coded words use upright text, and the currently playing word still highlights green.
- Right-click the spectrogram to play from that spot at **1x**, or right-click a word on the spectrogram to hear just that word at **1x**. On macOS, hold **Cmd** while scrolling to zoom, or use the buttons below the graph.
- Background vocals stay with their lead lines when Creator estimates word timing. Reopening an affected draft restores misplaced vocals that still match the source and keeps their timings.
- If a submission needs songwriter credits, the error points to **Metadata > Add field > Songwriter**.

### 🔍 Reviewing

- **Reviewer mode** and submission previews switch playback to **Repeat One**.
- Open a submission preview in Creator to edit that revision. Changes appear in the preview, and **Approve** greys out when **Approve with edits** is ready. **Use saved song draft** brings compatible edits into the review.
- Import TTML into an open review to keep its syllable splits and timings. Reopening that submission resumes the saved review draft.
- The review queue, history, and submission details show the submitter's role name.

### ⚙️ Settings

- Open **Spotify Tweaks > Enhance Spotify Performance > Manage** to choose individual tweaks. Removing sticky header blur, hiding Home play buttons while scrolling, and runtime CSS patches start on. Pausing rotating cover art and offscreen animations is optional.
- **Lyssna performance fixes** has a separate switch for volume dragging, Spotify interface updates, and Creator previews.
- A lone search result fills its settings group's full width.

## v1.5.0-0bc39eb

### ✍️ TTML Creator

- Words with singer colors use upright text.

## v1.5.0-fd7ba50

### 🔍 Reviewing

- The review queue, history, and submission details show the submitter's role name.

## v1.5.0-77a2871

### 🎤 Lyrics

- Singer colors fade out over half a second after each sung line ends.

## v1.5.0-a8c9251

### ✍️ TTML Creator

- Section singer names and lyric words use the same singer colors as the lyrics view. Words follow their assigned singer in both Write and Sync.

## v1.5.0-c734b60

### ⚙️ Settings

- A single search result fills the width of its settings group.

## v1.5.0-a7bbd93

### ⚙️ Settings

- **Sections and singers** spans the full row and uses shorter help text.

## v1.5.0-5e69733

### 🎤 Lyrics

- **Sections and singers** offers **Off**, **Only colors**, and **On**. Choose **Only colors** to keep singer colors while hiding section headings and singer names.
- Instrumental countdown dots appear below the section heading when a break leads into a new section.

## v1.5.0-90a5a93

### 🔍 Reviewing

- Import TTML into an open review to keep its syllable splits and timings. Reopening the review resumes the imported draft.

## v1.5.0-adce317

### 🔍 Reviewing

- **Approve with edits** keeps the submitted timing when applying matching lyric, section, and vocal edits from a song draft. To retime lyrics, open the submission in Creator.

## v1.5.0-20f0f77

### 🔍 Reviewing

- **Approve with edits** accepts the Creator draft preview for the song under review.
- **Approve** greys out when edits are ready, leaving **Approve with edits** as the active approval button.

## v1.5.0-f98ab5b

### 🔍 Reviewing

- **Reviewer mode** and submission previews switch playback to **Repeat One** while you review.
- Open Creator from a submission preview to edit that revision. Changes appear in the preview and enable **Approve with edits**. Choose **Use saved song draft** to attach edits you already made in Creator.

## v1.5.0-ccfc65d

### ✍️ TTML Creator

- Drag a section header to move it between lyric lines. Hold **Shift** while dragging to move the whole section.
- Deleting the first lyric moves the header to the next line in that section. An empty section keeps its header, and duplicating a lyric leaves the original header in place.

## v1.5.0-fe1100a

### ✍️ TTML Creator

- Background vocals stay next to their lead lines when Creator estimates word timing. Reopening an affected draft restores misplaced vocals that still match the source and keeps their timings.

## v1.5.0-2d0aacd

### ✍️ TTML Creator

- **Auto Detect BPM** starts on and shows a spectrogram beat grid using the best match from saved or imported audio, or Spotify's tempo when available. It leaves saved grids in place. Snapping and the metronome have their own controls.

## v1.5.0-6099dd3

### ✍️ TTML Creator

- Paste lyrics with standalone headings like `pre-chorus`, `chorus`, and `verse`. Creator turns them into sections without needing brackets or specific capitalization.

## v1.5.0-8fdbf6d

### ✍️ TTML Creator

- If Lyssna needs songwriter credits for a submission, the error points to **Metadata > Add field > Songwriter**.

## v1.5.0-436bb2b

### ✍️ TTML Creator

- Right-click the spectrogram to play from that position at **1x**. Right-click a word to preview just that word at **1x**.

## v1.5.0-8dbad95

### ⚙️ Settings

- Open **Spotify Tweaks > Enhance Spotify Performance > Manage** to choose individual performance tweaks. Sticky header blur removal, the Home scroll fix, and runtime CSS patches start on. Pausing rotating cover art or offscreen animations is optional.
- **Lyssna performance fixes** has its own switch for volume dragging, Spotify interface updates, and Creator previews.

## v1.5.0-bfd6c5f

### ✍️ TTML Creator

- On macOS, hold **Cmd** while scrolling to zoom the spectrogram. You can also use **Zoom in** and **Zoom out** below the graph.

## v1.5.0-9968296

### 🎤 Lyrics

- The default Lyssna lyrics lookup sends the track ID and ISRC. The plugin uses the returned lyrics according to your enabled sources and their priority.

## v1.5.0

### Lyssna Lyrics 1.5.0 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Sections and singers** adds headings such as Verse and Chorus and gives singers their own glow in the lyrics view. It's on by default for syncs with section or singer data.
- **TTML Creator** gets a beat grid, BPM detection, a metronome, and optional timing assistance for lining up words with audio.
- **Saved audio** recovers more audio around pauses and seeks. The Creator draws live and saved spectrograms from audio, so recordings no longer need a separate spectrogram cache.

### 🎤 Lyrics and sources

- **Animated Artwork** in **Appearance** offers **Off**, **Canvas**, and **Cover**. **Canvas** is the default and uses Apple Music artwork in the Canvas layout when Spotify Canvas is unavailable and **Canvas in lyrics** is enabled.
- Turn on **Rainbow lyrics** in **Effects** to see colors flow across the lyrics, even while playback is paused.
- The first singer glows blue and the second glows coral on active lines. The glow lasts through the final sung word, and **Experimental word sync** keeps section headings and singer assignments.
- Reorder or turn off providers directly in **Settings > Sources > Source priority**. **Spicy Lyrics** and **Netease** have been removed as sources.
- **Apple Music word sync** offers **Off**, **Prefer Community**, and **Prefer Apple**. Prefer Community keeps the Lyssna sync and shows a switch when an Apple Music word sync is available. Off hides that notice.
- Lyssna can look up an Apple Music fallback in the same request when the two providers are next to each other in your source order. Apple lyrics with a short declared duration can still load when their actual timings fit, and their credit reads **Apple Music**.
- lrc.red filters out syncs marked as AI-generated by default. Enable **Allow AI Syncs** on its source card to include them.
- **Now Playing** prepares artist photos and animated artwork before the sidebar opens, hides the Lyssna lyric card on instrumental tracks, and restores Lyssna's preview when you leave the lyrics view.

### ✍️ TTML Creator

- Open **Tempo** under the spectrogram to enter BPM, tap a tempo, or use **Find BPM** on recorded or imported audio. Preview a candidate, adjust the beat grid, or listen to the metronome.
- **Timing assistance** in **Creator Settings > Experimental** defaults to **Off**. **Spectrogram assistant** uses nearby changes in the audio and offers **Softness** and **Accuracy** controls. **Snap to nearest beatline** uses your tempo grid for timing keys. Hold **Shift** while dragging words or their edges to snap with the selected aid.
- **Center playhead** keeps playback centered and lets you scroll the spectrogram to seek. Zoom and position are saved per song. **Voice view** highlights vocal frequencies, and right-clicking a timed word or line plays its clip when the relevant audio is saved or loaded.
- **Predictive word after pause** is on by default. It can start a lead or background word up to 50 ms before your timing tap when there's room in the gap.
- When you open the Creator, it marks the current lyric line and word. During overlapping vocals, auto-scroll follows the latest lead line.
- Select multiple lines to copy, paste, or duplicate them in song order. Paste below a selected destination line with **Ctrl + V**, duplicate with **Ctrl + D**, or select all lines with **Ctrl + A**. Use **Cmd** on Mac. Undo and redo work across editor controls and handle pending text edits first.
- Drag selected lines by their numbers to move them across sections. Drop onto the upper half of a section's first lyric line to join it at the start. Drag a section heading to move the whole section.
- Inline word fields grow as you type and stay one line tall. A trailing space separates joined words without changing timing. **Alt + -** (**Option + -** on Mac) inserts an em dash in text fields. Typing spaces leaves playback running.
- Turn off **Double-click to play section** in **Creator Settings > Timing** to edit a word while audio keeps playing.
- Draft preview switches to Spotify audio at 1x and keeps your timestamp and **Repeat One**. **Back to Creator** restores your editor audio and speed when the audio covers the current position. Exiting an unchanged draft keeps Spotify playing.
- With **Repeat One** active in the Creator, **Previous** jumps to the beginning and **Next** pauses at the end.
- Creator settings use the main Lyssna dialog, with search and separate **Settings** and **Controls** tabs. **Reset keys** sits beside the account button.
- The centered waveform is easier to read with quiet audio. **Load audio** and **Share Spotify audio** stay below the editor when the spectrogram is closed. Playback speed and Auto Record progress sit beside the waveform when there is room.
- Rapid timing taps redraw less of the editor, and the spectrogram draws word blocks for the visible time range.

### 🎧 Recording and stored data

- **Share Spotify audio** puts the illustrated sharing guide and volume warning in one dialog. **Don't show this again** appears from the second time the dialog opens.
- Recording locks Spotify's volume at **50%**. Hover over the dimmed volume slider for an explanation. Your previous volume returns when capture stops or the track is fully saved.
- Sharing stays active when you switch songs or leave the Creator. With **Auto Record** off, Lyssna saves audio only while the editor is open.
- Replaying a missing section can fill the gap. Lyssna matches overlapping audio before joining it and smooths clicks at joins during playback and export, including in older recordings.
- In **Saved audio**, use **Skip to missing** to find gaps or enable **Skip if 100%** to skip fully saved tracks during Auto Record outside the editor.
- Delete a recording while Spotify audio is shared. To record the same track again, seek back to its start.
- On Windows, saved audio playback follows Spotify's measured volume curve. Imported files get a small boost above 50% volume.
- **Manage Stored Data** shows sizes in MB and includes song details, cover art, and saved animated artwork. Hover over a cover to play the associated track in Spotify where available.
- Older recordings are marked **v1**, with a **Clear v1 recordings** action. New recordings are marked **v2**. The update clears legacy spectrogram files, and you can still export a spectrogram PNG from a saved recording.

### 🎁 Spotify Wrapped

- **Your Top Songs** shows the playlist cover and name with the library button underneath.
- Long artist, song, and album names shrink to fit their columns on exported share cards.

### ⚙️ Settings and updates

- Open **Settings > Advanced > Reset** to restore default settings or clear Lyssna data from this device.
- Click a slider's value to type it or click **Reset** to restore its default. Global and per-song lyric offsets support 1 ms adjustments. Resetting **Canvas frame** resumes Canvas playback.
- Settings has updated buttons, a search hover state, and fades where content continues above or below the scroll area. One-time imports from compatible plugins remain available after removing live preference syncing.
- **Details** shows Stable patch notes before **Update and reload**. Update notices widen to fit the title when there's room.
- With **Diagnostic logging** enabled, exported logs include lyric size changes, audio capture and saving failures, and upload cooldowns.

### 🔍 Reviewing and contributions

- Review locks reconnect less often during outages, report release failures, and release a lock that arrives after you've left the submission.
- TTML Creator drafts retain the original sync timings when the source has a track-link offset.
- Playback in Lyssna Lyrics counts as a **play**. **Views** count lyrics read on lyssna.org.
- Signed-in authors affected by the sync pull can see a notice with links to request copies of their TTMLs and export their Lyssna data.

### 🛠️ Fixes

- A temporary failure or rate limit for one kind of Lyssna request leaves other kinds of requests available. A failed renewal signs you out only when Lyssna refuses the session.
- The **Saved audio** popover reopens in one click after you dismiss it by clicking elsewhere.

## v1.4.4-f4082e4

### ✍️ TTML Creator

- The em dash shortcut is now **Alt + -** while typing in the Creator.

## v1.4.4-cbdb45f

### ✍️ TTML Creator

- Inline word edit boxes grow horizontally as you type and stay one line tall.

## v1.4.4-acba57c

### ✍️ TTML Creator

- Press **Ctrl + -** while typing in the Creator to insert an em dash.

## v1.4.4-83f5ac4

### ✍️ TTML Creator

- Drop a section's first line just above its heading to make it the last line of the previous section. The heading moves to the next line in its section.
- Drag a section heading to move its lines together.

## v1.4.4-d3e9d64

### 🎤 Lyrics

- Singer colors and glow last through the final sung word, even with early scrolling enabled.

## v1.4.4-b3e5083

### ✍️ TTML Creator

- Inline word edit boxes match the timestamp width. Long text scrolls inside the box while the word cell keeps its size.

## v1.4.4-cd958f8

### ✍️ TTML Creator

- Inline word edits grow horizontally as you type and stay one line tall.

## v1.4.4-ee9e95d

### ⚙️ Settings

- The artwork picker is labeled **Animated Artwork** and takes up less space.

## v1.4.4-f90dff6

### ✍️ TTML Creator

- The waveform is 20% narrower and its row lines up with Spotify's playbar buttons on the right.

## v1.4.4-b6abc36

### ✍️ TTML Creator

- The centered waveform uses the empty space between Spotify's side controls, with recording progress and playback speed on the right.

## v1.4.4-cf5dadd

### ✍️ TTML Creator

- Recording progress and playback speed sit to the right of the centered waveform when the row can fit them.
- The waveform scales to the audio's peaks, making quiet recordings and imported audio easier to read.

## v1.4.4-e80d74f

### ✨ Highlights

- Turn on **Rainbow lyrics** in **Effects** to see colors flow across the lyrics, even while playback is paused.

### 🎤 Lyrics

- **Sections and singers** is on by default. **Experimental word sync** keeps section headings and singer assignments when it estimates timing.

### ⚙️ Settings

- Scrollable settings fade at the top and bottom wherever more content is just out of view.

### ✍️ TTML Creator

- Find **Load audio**, **Share Spotify audio**, and sharing status at the left below the spectrogram. They stay available when the spectrogram is closed.
- Recording progress and playback speed move below the centered waveform when they need more room.

## v1.4.4-3ad05ce

### 🎤 Lyrics

- **Sections and singers** now uses blue for the first singer and coral for the second.

## v1.4.4-644ab59

### 🎤 Lyrics

- With **Sections and singers** enabled, lyric lines lose their singer color when they stop being active.

## v1.4.4-8681f69

### 🛠️ Fixes

- Closing Lyrics view restores Lyssna's Now Playing preview without flashing Spotify's lyrics first.
- The **Lyssna Auto Record** prompt follows the **Liquid Glass** setting.

## v1.4.4-90f6fd1

### ✨ Highlights

- **Source priority** in **Sources** fits more providers on screen with shorter cards.

## v1.4.4-c1fe634

### ✍️ TTML Creator

- The waveform and timestamps center beneath the playback buttons. The side controls switch to a more compact layout when space is tight.
- **Load audio**, **Share Spotify audio**, and the sharing status sit to the left of the waveform. Recording progress and playback speed sit to the right.

## v1.4.4-e9e5fe6

### ✨ Highlights

- Reorder and enable lyric sources directly in **Source priority** at the bottom of the **Sources** tab.

## v1.4.4-70ee09d

### ✨ Highlights

- Turn on **Sections and singers** under **Lyrics** to show section headings and singer colors when the sync includes them.
- Choose **Off**, **Canvas**, or **Cover** for **Apple Music animated artwork** under **Appearance**. Canvas is the default.

### 🎁 Spotify Wrapped

- The **Your Top Songs** story shows the playlist cover and name with the library button underneath.

### ⚙️ Settings

- Settings search highlights on hover.
- Removed Netease from lyrics sources and removed live preference syncing. One-time imports from compatible plugins are still available.

## v1.4.4-1a3d1cf

### ✨ Highlights

- The **Allow AI Syncs** toggle now sits beside the other lrc.red controls under **Sources**.

## v1.4.4-df07ee5

### ✨ Highlights

- Now Playing prepares artist photos and animated artwork before the sidebar opens. Instrumental tracks no longer show a Lyssna lyrics card there.
- lrc.red skips syncs marked as AI-generated by default. Turn on **Allow AI Syncs** under **Sources** to include them.
- The TTML draft preview buttons are rounded again.

## v1.4.4-97ec762

### 🛠️ Fixes

- A busy or rate limited Lyssna request now pauses only that kind of request, so lyrics keep loading.
- Your Lyssna sign-in ends on a failed renewal only when Lyssna refuses it.
- Review locks report a failed release, reconnect less often during outages, and no longer stay held on a submission you have left.
- Netease lyrics need a matching length and either the same artist or album.
- TTML Creator drafts made from Lyssna lyrics no longer include a track link's timing offset.

## v1.4.4-8f8779a

### ✨ Highlights

- Long artist, song, and album names shrink to fit their column on Wrapped share cards.
- Lyrics from Apple Music are credited as **Apple Music**.
- Removed Spicy Lyrics from the source list and automatic fallback.

## v1.4.4-85c4a7f

### ✨ Highlights

- Apple Music animated artwork uses the Canvas layout in **Lyrics** when Spotify Canvas is unavailable and **Canvas in lyrics** and **Animated covers** are enabled. Use **Canvas frame** to freeze it.

## v1.4.4-8517522

### ✨ Highlights

- Drag words and timing edges freely in the **TTML Creator** spectrogram. Hold **Shift** during the drag to snap using the active timing mode.

## v1.4.4-18bde6f

### ✨ Highlights

- When **Lyssna Lyrics** and **Apple Music** are consecutive enabled sources, the plugin can find the Apple Music fallback in the same request. Other providers keep their place in your source order.

## v1.4.4-5831861

### ✨ Highlights

- Signed-in authors affected by a lyrics pull can see a notice with links to request copies of their syncs and export their Lyssna data.

## v1.4.4-0f39ec7

### ✨ Highlights

- With **Diagnostic logging** enabled, **Export log** includes lyric text size changes, the saved values, and the font sizes measured in the lyrics view.

## v1.4.4-5cc7a42

### ✨ Highlights

- **Undo** and **Redo** work from focused TTML Creator controls and the playbar. Undo handles pending text edits first, then returns to draft history once the field is back to its saved value.
- Press **Ctrl+A** or **Cmd+A** once to select every line in the editor. Focused text fields still support selecting their own text.

## v1.4.4-58b2a3f

### ✨ Highlights

- Apple Music lyrics can load when their last lyric ends after the duration declared in the file and still fits the playing track.

## v1.4.4-6ccc4b5

### ✨ Highlights

- In **TTML Creator**, type a space at the end of a word while editing it to separate it from the next joined word without changing either timestamp.

## v1.4.4-ff4673a

### ✨ Highlights

- **Find BPM** in **TTML Creator > Tempo** compares shorter sections to find beats in recordings with gaps or timing drift. It also explains when there is too little saved audio to analyze.

## v1.4.4-480fa8e

### ✨ Highlights

- In **TTML Creator > Settings > Experimental**, use the **Timing assistance** dropdown to choose one timing aid. It starts **Off**.
- **Spectrogram assistant** nudges dragged words and edges toward nearby audio changes. Use **Softness** to control how far they move and **Accuracy** to require a clearer signal.
- **Snap to nearest beatline** uses the grid set in **Tempo** for timing keys and word drags. Hold **Shift** to bypass snapping.

## v1.4.4-154f49c

### ✨ Highlights

- In **TTML Creator**, open **Tempo** below the spectrogram to set BPM, tap a beat, find BPM candidates from your audio, or turn on the metronome. Preview candidates before applying them and use **Snap to grid** for timing edits. Hold Shift while dragging to move freely.
- **Center playhead** keeps the playhead in the middle and lets you scroll to seek. Each song remembers its spectrogram zoom and position.
- **Voice view** brings out vocal frequencies in imported or recorded audio.
- Right-click a timed word or line in the spectrogram to audition the exact clip when its audio is available on the device. Short fades smooth out the clip boundaries.

## v1.4.4-3445717

### ✨ Highlights

- Inline word fields in **TTML Creator** are larger, making it easier to click where you want the caret. The fields grow as you type.
- Turn off **Double-click to play section** in **TTML Creator settings > Timing** to edit words without seeking during playback. The setting starts on.

## v1.4.4-c9b174c

### ✨ Highlights

- Apple Music lookups use your Lyssna sign-in, so admins receive the API's daily cap exemption. The current song checks again when you sign in or switch accounts.
- Restored the original **Sync is Available!** notice and **Switch?** button in the lyrics footer.

## v1.4.4-954b7c4

### ✨ Highlights

- In **Settings > Sources**, **Apple Music word sync** now offers **Off**, **Prefer Community**, and **Prefer Apple**. Choose **Prefer Community** to keep the Lyssna sync and see an Apple Music switch in the lyrics footer when both syncs are available.

## v1.4.4-4986cb1

### ✨ Highlights

- Restored round buttons in the lyrics toolbar.

## v1.4.4-e8c6a04

### ✨ Highlights

- **Build Channels** aligns **Switch**, **Current**, and **Apply and reload** with the footer button's right edge. Use the trash icon to the left of **Switch** to remove a saved build.
- **Auto Record**, **Saved audio**, and other popups use the same rounded-square buttons as **Settings**.

## v1.4.4-308b81d

### ✨ Highlights

- **Build Channels** lines up its action buttons with the left edge of the footer button when there is enough room.
- The Stable playbar tooltip reads **Lyssna Lyrics**.

## v1.4.4-38f564e

### ✨ Highlights

- **Settings** buttons, tabs, the Account button, and the search field use the rounded corners and subtle outlines from **Manage Stored Data**.

## v1.4.4-dfaacdb

### ✨ Highlights

- **TTML Creator Controls** uses rounded-square shortcut buttons that match the download buttons in **Manage Stored Data**.

## v1.4.4-042bc25

### ✨ Highlights

- **TTML Creator Controls** uses compact shortcut rows and shows groups side by side when there is room. **Reset keys** is now beside Account.

## v1.4.4-14a8d55

### ✨ Highlights

- **TTML Creator settings** use the main Lyssna settings dialog, including search and the footer, with **Settings** and **Controls** tabs for the editor.
- The **TTML Creator** playbar draws its waveform from saved audio and updates as new audio is recorded.

## v1.4.4-387bf26

### ✨ Highlights

- The **Share Spotify audio** picker stays clear of the colored window verification strip. The strip appears briefly after you confirm sharing.

## v1.4.4-40896a2

### ✨ Highlights

- **TTML Creator** has separate **Settings** and **Controls** tabs. **Predictive word after pause** is on by default and starts lead or background words up to 50 ms before your tap when there is room in the gap.
- **Share Spotify audio** stays available in the spectrogram while using saved or imported audio for the current track.

## v1.4.4-126238a

### ✨ Highlights

- After deleting **Saved audio**, seek to the start of the same song to record it again while sharing stays active.
- Playback in Lyssna Lyrics counts as a **play** in Lyssna stats. **Views** count lyrics read on lyssna.org.

## v1.4.4-ccf8500

### ✨ Highlights

- **Saved audio** keeps tracks with gaps eligible for recording, including older tracks marked complete before all their audio was saved.
- Replaying a missing section blends matching audio at the join and can replace silent dropouts when the new recording matches the saved waveform.

## v1.4.4-4467c46

### ✨ Highlights

- The **TTML Creator** spectrogram playhead snaps to Spotify's confirmed pause position, and the last buffered audio is saved immediately.
- Removed **Saved audio trim**. Saved audio on Spotify Desktop uses the calibrated volume curve.

## v1.4.4-58497fa

### ✨ Highlights

- **Saved audio** keeps a longer buffer around pauses so late Spotify position updates leave fewer gaps when playback resumes.

## v1.4.4-5252668

### ✨ Highlights

- Pausing from **TTML Creator** keeps the recording buffer so playback can resume without leaving a gap from the seek delay.

## v1.4.4-2ac5fc9

### ✨ Highlights

- **Saved audio** keeps buffered audio around a pause and resumes capture without the seek delay when playback continues from the same spot.
- The Spotify seekbar stops animating when playback pauses.

## v1.4.4-ea4092c

### ✨ Highlights

- **Saved audio** smooths clicks at recording joins during playback and export while keeping lyric timing intact. This also works for existing recordings.

## v1.4.4-b7dd5fb

### ✨ Highlights

- Hover over a cover in **Manage Stored Data** to play its song in Spotify.
- **Animated cover art** shows the saved animation alongside available song and album details.

## v1.4.4-e459b29

### 🛠️ Fixes

- Filling gaps in **Saved audio** preserves audio already recorded. Waveform matching also handles larger timing shifts after a pause or seek.

## v1.4.4-a4302a0

### 🛠️ Fixes

- **TTML Creator** auto-scroll stays on the latest lead line when vocals overlap, so playback keeps its place as earlier lines finish.

## v1.4.4-4dfad49

### 🛠️ Fixes

- The **TTML Creator** spectrogram draws again as Spotify audio is recorded.

## v1.4.4-cd9660e

### 🛠️ Fixes

- Spotify audio capture uses several playback clock readings after a pause or seek. When a new pass overlaps saved audio, Lyssna matches the waveforms before placing it. If the match is uncertain, Lyssna protects the overlapping audio already saved.

## v1.4.4-8f2b3c3

### ✨ Highlights

- Delete an individual recording from **Saved audio** or **Manage Stored Data** while sharing Spotify audio. If you delete the song that's playing, Auto Record resumes on the next song.

## v1.4.4-423006d

### 🛠️ Fixes

- **Skip to missing** can look for gaps while audio is still being recorded. If the lookup or seek stalls, the button becomes available again so you can retry.

## v1.4.4-d1cd0fc

### 🛠️ Fixes

- **Don't show this again** appears in **Share Spotify audio** from the second time the prompt opens, so everyone sees the sharing instructions first.

## v1.4.4-bef0d45

### ✨ Highlights

- Check **Don't show this again** and click **Continue** in the **Share Spotify audio** prompt to skip Lyssna's instructions on future shares.

## v1.4.4-36489ea

### ✨ Highlights

- **Manage Stored Data** shows cover art beside saved items, with format dropdowns styled like Settings and compact export and delete buttons. Item sizes and totals use MB.

## v1.4.4-b746717

### ✨ Highlights

- The **Share Spotify audio** dialog shows the Lyssna microphone and uses Lyssna green for the guide's callouts. The first step now simply says to select Spotify.

## v1.4.4-d9c373c

### ✨ Highlights

- **Share Spotify audio** now shows the volume warning and sharing instructions in one dialog. On desktop, the illustrated guide is visible before you open the picker.

## v1.4.4-b94bb13

### 🛠️ Fixes

- After clicking away from **Saved audio**, click the recording percentage once to reopen it.

## v1.4.4-59198a2

### ✨ Highlights

- Turn on **Skip if 100%** in **Saved audio** to skip tracks already fully saved on this device. With **Auto Record** sharing Spotify audio outside the editor, unfinished tracks play and record as usual.

## v1.4.4-a2fc15b

### ✨ Highlights

- After copying lines in **TTML Creator**, click a destination line and press **Ctrl+V** (**Cmd+V** on Mac) to paste directly below it. Creator can paste its copied lines when Spotify doesn't deliver the clipboard event.

## v1.4.4-fb765e2

### ✨ Highlights

- **Undo** and **Redo** in TTML Creator work after clicking the playbar, sliders, or an unchanged lyric field. While typing in a field, the shortcuts undo and redo your typing there.

## v1.4.4-00eaeb3

### ✨ Highlights

- Select multiple lines in **TTML Creator** and use **Ctrl+C** and **Ctrl+V** to copy and paste them, or **Ctrl+D** to duplicate them below the selection. Both keep the lines in song order. Use **Cmd** on Mac.

## v1.4.4-3f1312e

### ✨ Highlights

- The **Type word here** field in TTML Creator grows as you type, up to the width of the lyric row.
- Typing spaces in TTML Creator text fields leaves playback running. **Space** still toggles playback outside text fields.

## v1.4.4-6becce0

### ✨ Highlights

- The **TTML Creator** waveform has more room. Recording progress and playback speed sit to its right, and the waveform can shrink in narrower windows.

## v1.4.4-87b04a0

### ✨ Highlights

- Audio sharing status appears in its own bubble to the left of the spectrogram controls. Longer messages wrap inside the bubble.

## v1.4.4-edff1f0

### ✨ Highlights

- The **TTML Creator** waveform and playback buttons stay centered as recording and speed controls appear. In narrow windows, the extra controls move to a second row.

## v1.4.4-0ec49ff

### ✨ Highlights

- **TTML Creator** puts playback speed to the right of the saved audio percentage. The recording meter only appears with **Auto Record** enabled. Manual sharing is still available from the spectrogram.

## v1.4.4-2a1e450

### ✨ Highlights

- On Windows, **TTML Creator** uses Spotify's measured volume curve for recording and replay. Saved audio recorded at Lyssna's 50% lock now follows Spotify's volume across the slider.
- **Saved audio trim** starts at 0 dB. Adjust it for older recordings made at a different volume.

## v1.4.4-87441be

### ✨ Highlights

- Use **Settings > Tools > Saved audio gain** to match saved recordings to Spotify playback. The boost applies above 50% volume and leaves audio exports untouched.
- The spectrogram toolbar sits below the plot and uses the space beside Spotify's playback controls when it fits. Resizing the plot only changes the plot height.

## v1.4.4-8670d86

### ✨ Highlights

- **TTML Creator** hands playback back to Spotify at the current timestamp when you exit with unchanged lyrics, even if you were listening to local audio.
- Imported audio plays a little louder above 50% volume, with up to 2 dB of playback boost.
- **Load audio** and the spectrogram controls sit below the sharing status. Buttons show labels when they fit and switch to icons in narrow views.
- The **Audio sharing guide** shows the picker image as soon as it opens.

## v1.4.4-c059beb

### ✨ Highlights

- Reopen the **Audio sharing guide** from the **?** next to the spectrogram controls. On Spotify Desktop, **View sharing screenshot** shows which picker controls to use.
- The **Volume while recording** warning matches Lyssna's other dialogs and follows the **Liquid Glass** setting.

## v1.4.4-206fc96

### ✨ Highlights

- Spotify's volume unlocks at 100% recording coverage, and volume stays adjustable when you play a fully recorded track.
- **Manage Stored Data > Saved audio** tags existing recordings **v1** and new recordings **v2**. Choose **Clear v1 recordings** to delete the old recordings together.
- The legacy **Saved spectrograms** row has been removed. You can still export spectrograms from **Saved audio**.

## v1.4.4-4bd3aff

### ✨ Highlights

- This update removes spectrograms saved by older builds. **Manage Stored Data** still shows **Saved spectrograms** so you can check the size after cleanup. Creator draws spectrograms from your saved audio.

## v1.4.4-4392a3a

### ✨ Highlights

- **TTML Creator** keeps recording when Spotify rounds the locked 50% volume or reports it late.
- With **Diagnostic logging** enabled, **Export log** shows whether sharing delivered audio and whether saving failed.

## v1.4.4-8f5ef95

### ✨ Highlights

- **TTML Creator** draws spectrograms from saved audio as you scroll. New recordings take up less space, and older spectrograms still fill gaps in the audio.
- In **Manage Stored Data > Saved audio**, choose **Export spectrogram** to save a PNG.
- Hover over Spotify's dimmed volume slider to see why it's locked while recording.

## v1.4.4-3ac87ce

### ✨ Highlights

- **TTML Creator** and **Auto Record** warn before recording can change your volume. While recording, Spotify's volume locks at 50% and the slider dims. Your previous volume returns when recording stops or pauses outside Creator with **Auto Record** off.
- On Windows, the warning shows how to set Spotify's separate **Volume Mixer** slider to 100%.

## v1.4.4-414c09c

### ✨ Highlights

- **TTML Creator** keeps Spotify audio sharing active when you switch songs or close and reopen the editor. With **Auto Record** off, new audio and spectrogram data are saved only while the editor is open.

## v1.4.4-4a91fa1

### ✨ Highlights

- Update toasts widen to fit the title when there's room.
- **Details** shows Stable patch notes in Spotify before you choose **Update and reload**.

## v1.4.4-7dbfa62

### ✨ Highlights

- In **TTML Creator** with **Repeat One** on, **Previous** jumps to the start of the song and **Next** pauses at the end.

## v1.4.4-dd84715

### ✨ Highlights

- **TTML Creator** hands playback back to Spotify at 1x in the draft preview. **Back to Creator** restores your editor audio and speed at the preview's current timestamp when the audio covers that part of the song.
- Creator centers on the current lyric when you open it. A play icon marks the playback line, and a green underline marks the word at the playhead.

## v1.4.4-efa5068

### ✨ Highlights

- With **Diagnostic logging** enabled, **Export log** shows what started an API cooldown and whether it affected the upload history check or the submission itself.

## v1.4.4-dd142a6

### ✨ Highlights

- **TTML Creator** keeps **Repeat One** active while you preview your draft after leaving the editor. Spotify returns to your previous repeat mode when you close the preview or switch to **Original lyrics**.

## v1.4.4-40123c0

### ✨ Highlights

- In **TTML Creator**, drag selected lines by a line number onto the top half of a section's first lyric line to add them to the start of that section. The heading moves above the selection, and word timings stay intact.

## v1.4.4-3e2dd20

### ✨ Highlights

- **TTML Creator** does less work during rapid timing taps. It reuses timing data for untouched lines and updates focus and scrolling after the tap.
- The **spectrogram** skips offscreen word blocks and updates its hover tooltip at most once per frame. The spectrogram and waveform playheads still move every frame during playback.

## v1.4.4-0e3c237

### ✨ Highlights

- In **TTML Creator**, drag a line by its number and drop it on a section heading to move it above that section. Dragging a selected line moves all selected lines in order.

## v1.4.4-20cb422

### ✨ Highlights

- In **Settings > Advanced > Reset**, restore your settings to their defaults or clear all Lyssna data stored on this device.

### ⚙️ Settings

- Click **Reset** beside a settings slider to restore its default. For **Canvas frame**, Reset resumes playback.
- Click the number beside a slider and type a value. Global and per-song lyric offsets accept values down to 1 ms.

## v1.4.4

### Lyssna Lyrics 1.4.4 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **TTML Creator** picks the best available timing when you start a draft. It tries word sync first, then line sync, then plain lyrics from your enabled sources. It skips Spicy Lyrics API results.
- **Wrapped playback** does less work per frame while synced lyrics and the visualizer are on screen.

### ✍️ TTML Creator

- Overlapping vocals keep their original TTML order. Adding Genius section headings no longer makes those lines show up as removed and re-added on Lyssna.

### 🎁 Spotify Wrapped

- On split stories, text moves up when the lyrics panel would cover it.
- On the recap screen, the lyrics panel narrows or moves below the share cards to keep them visible. The panel animates as it opens, resizes, and closes.
- Duet lyrics follow your alignment settings. The playlist save button and Wrapped Twin's **Save to Liked Songs** button are centered.

## v1.4.3-e6f768c

### ✨ Highlights

- Spotify Wrapped does less work per frame while showing synced lyrics and the audio visualizer.

## v1.4.3-958b479

### ✨ Highlights

- **TTML Creator** keeps overlapping lyrics in their original order, so adding song sections no longer makes those lines look added or removed on upload.

## v1.4.3-f5a72b3

### ✨ Highlights

- On split Wrapped stories, the text slides up only when the lyrics card overlaps it.
- On the recap page, the lyrics card narrows to clear the share cards and animates as it appears, resizes, or closes.

### 🎁 Spotify Wrapped

- Duet lines follow your lyric alignment settings in the Wrapped lyrics card.
- The playlist save button and the Wrapped Twin's **Save to Liked Songs** button are centered again.

## v1.4.3-ea8e35b

### ✨ Highlights

- **TTML Creator** starts drafts with the best sync from your enabled sources, preferring word timing over line timing. Spicy Lyrics is excluded.

## v1.4.3

### Lyssna Lyrics 1.4.3 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Cinema mode** fills the Spotify window with lyrics and hides the window buttons and menu. Find it beside **Full screen** in the lyrics control pill.

### ⚙️ Settings

- **Remember fullscreen state** keeps your choice of **Cinema mode** or **Full screen** when Spotify reopens. If Spotify needs a click, choose **Resume full screen**.
- **Press F for fullscreen** opens or exits fullscreen lyrics. Both settings are off by default in **Advanced > Preferences**.

### 🎤 Lyrics

- The highlight covers the full shape of slanted letters in line-synced lyrics.
- The title and artist sit closer to the seek bar when fullscreen Canvas is idle.

### 🎁 Spotify Wrapped

- **Listening Place** fills the pane with the video or panorama, even with lyrics visible.
- On split stories, the left text column makes room for lyrics while artwork and rankings on the right keep their layout.

## v1.4.2-d155b11

### ✨ Highlights

- **Listening Place** fills the pane even with lyrics visible.
- On split stories, the left text column makes room for lyrics while the right side keeps its layout.

## v1.4.2-75441f9

### ✨ Highlights

- The **Cinema** control pill moves up once Spotify hides its window buttons.

## v1.4.2-37d7a4b

### ✨ Highlights

- **Cinema mode** hides Spotify's window buttons and menu. They return when you leave Cinema.

## v1.4.2-2c3d444

### ✨ Highlights

- Find the **Cinema mode** button beside **Full screen** in the lyrics control pill.

## v1.4.2-37bab61

### ✨ Highlights

- **Remember fullscreen state** keeps your choice when Spotify minimizes. Use **Resume full screen** if Spotify needs a click when you return.
- **Cinema mode** has a new window icon on both toolbars.

## v1.4.2-1cbd797

### ✨ Highlights

- **Remember fullscreen state** remembers **Cinema** and **Full screen**. If Spotify requires a click after reopening, clicking the lyrics resumes display fullscreen.

## v1.4.2-f39b57a

### ✨ Highlights

- **Cinema** fills the Spotify window. Find it beside **Full screen** in the playbar and lyrics toolbar.
- **Remember fullscreen state** keeps lyrics in Cinema if Spotify drops fullscreen when reopening its window.

## v1.4.2-4b3a4a9

### ✨ Highlights

- **Remember fullscreen state** keeps fullscreen lyrics open while Spotify finishes starting up.

## v1.4.2-3dbcc97

### ✨ Highlights

- **Remember fullscreen state** restores the fullscreen lyrics layout inside Spotify after a restart or refresh.
- **Press F for fullscreen** opens or toggles fullscreen lyrics. Both options are off by default in **Advanced > Preferences**.

## v1.4.2-47ccd12

### ✨ Highlights

- The title and artist sit closer to the seek bar when fullscreen Canvas is idle.

## v1.4.2-45e275e

### ✨ Highlights

- Line-synced lyrics keep the full shape of slanted letters while the line fills.

## v1.4.2

### Lyssna Lyrics 1.4.2 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Wrapped fits smaller Spotify panes.** Lyrics get their own space below the story, even with the sidebar open.
- **Review drafts survive a restart.** Pick up unsent replies, decision notes, and selected decisions where you left off.

### 🎁 Spotify Wrapped

- **Get Started** brings playback to this computer when you're listening on another Spotify Connect device.
- Ambient audio follows Spotify's selected speakers when the desktop client can match them.
- Close a suspended recap with the **X** beside **Resume Wrapped**. Resume appears after you select **Get Started** and stays above the playback bar.
- The Wrapped logo spins once as its label opens.

### 🎤 Lyrics and TTML Creator

- Arabic and Persian lyrics wrap from the right. Timed highlights follow the reading direction, and embedded English words stay in order.
- Open a line-synced submission and edit individual words while keeping line timing in exports and submissions.
- **Mark as instrumental** is available to Trusted accounts and above.

### 🔍 Reviewing

- **Comment on line** and **Comment on word** include every matching timestamp when a lyric line repeats. Quotes use straight double quotes.
- The decision box scrolls with the conversation and stays clear of update notices.

### 🛠️ Fixes

- The blue Spotify releases dot clears when you open **What's New > Spotify releases**.

## v1.4.1-e9c7753

### ✨ Highlights

- **Mark as instrumental** appears for Trusted accounts and above in the lyrics view and TTML Creator.

## v1.4.1-32db362

### ✨ Highlights

- Wrapped reserves space below the story for lyrics and buttons at every pane size, including 1440p with the sidebar open.
- The lyrics panel shows more lines in a typical 1080p Spotify window.

## v1.4.1-9628b1c

### ✨ Highlights

- On 1080p and in smaller Spotify panes, Wrapped fits headlines and artwork above a dedicated footer for lyrics, save, and download controls.
- The visualizer takes up less space and hides in tight layouts.

## v1.4.1-75535f1

### 🎁 Spotify Wrapped

- **Get Started** moves playback from another Spotify Connect device to this computer before the recap begins.

## v1.4.1-156f490

### 🎁 Spotify Wrapped

- Ambient audio follows Spotify's selected speakers when the desktop browser can match them. It stays quiet if that output is unavailable.
- The Wrapped logo spins once when the label starts to expand. Quick hovers leave it still.

## v1.4.1-8cfaeb7

### 🔍 Reviewing

- Unsent replies, decision notes, and decision choices survive a refresh or restart.
- The decision box scrolls with the conversation and stays above overlapping update notices.

## v1.4.1-f3bb47f

### 🔍 Reviewing

- **Comment on line** and **Comment on word** put every matching timestamp in one quote when a lyric line repeats.

## v1.4.1-46e7ea7

### 🔍 Reviewing

- Quotes inserted into review notes use straight double quotes.

## v1.4.1-1c11655

### 🎤 Lyrics

- Arabic and Persian lyrics wrap from the right. Timed highlights follow the reading direction, and embedded English words stay in order.

## v1.4.1-a2498b6

### 🎁 Spotify Wrapped

- Close a suspended recap with the **X** beside **Resume Wrapped**. Resume appears after you select **Get Started**, and its controls stay above the playback bar when Spotify Connect expands it.

## v1.4.1-1dbffa0

### 🛠️ Fixes

- The blue Spotify releases dot clears after you view **What’s New → Spotify releases**.

## v1.4.1-8c08c65

### ✨ Highlights

- **TTML Creator** keeps line timestamps on the row when you open a line-synced submission. You can edit each word separately, and exports and submissions keep the line timing.

## v1.4.1

### Lyssna Lyrics 1.4.1 is out 🎉

Look for the update notice in Spotify, or [install Lyssna Lyrics](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Your account beside Search.** Click your avatar and name in Lyssna Settings to open your account. If you’re signed out, **Sign in** opens the approval page in your browser.

### 🔍 Reviewing

- One browser approval now connects the reviewer, moderator, or admin access your Lyssna account already has. If you’re signed in and the review queue asks for access, open **Account** in Settings and choose **Connect staff access**.

### 🎁 Spotify Wrapped

- The visualizer reacts to Spotify’s ambient music. In **Listening Place**, it also follows the featured song you bring into the center.

### 🛠️ Fixes

- Sign-in, Review, and Wrapped show when the API returns an error, the plugin is waiting to retry, or the connection times out. The message includes the HTTP status and retry time when available.

## v1.4.0-12b26d3

- The Account button switches the main Settings panel to your account. Search and the other settings tabs stay visible.

## v1.4.0-644c408

- Open your account from your avatar and name beside Settings search. When you’re signed out, **Sign in** starts browser approval directly.
- Sign-in, Review, and Wrapped show API error codes and distinguish rate limits from local cooldowns and connection failures.

## v1.4.0-7fe9cab

- **Account** is the first tab in Lyssna Settings. Sign in, open your profile, or manage staff access there.

## v1.4.0-00d7d0b

- One browser approval now connects your existing reviewer, moderator, or admin access when you sign in. If you’re already signed in with an older session, use **Connect staff access** for a one-time browser approval without pasting a code.

## v1.4.0-41376a3

- Use **Connect staff access** in Settings to restore your review and admin tools after signing in through the browser. Approve with your Lyssna account, then paste the result into Spotify.
- The Wrapped visualizer reacts to Spotify’s ambient music and follows the featured songs in Listening Place.

## v1.3.1-0a1c047

- Wrapped offers Create account and Sign in. The sign-in page includes Discord desktop and browser options.

## v1.3.1-371322d

- Wrapped offers Create account, Continue with Discord, and Sign in. The Discord option opens Lyssna’s approval page, where you can continue in the Discord desktop app or your browser.

## v1.3.1-5f41eb3

- Wrapped preloads lyrics for one upcoming song and reuses them when captions open.
- Wrapped and Apple song lookups wait before retrying after rate limits.
- Time Machine automatically plays the first year’s song when the year picker opens.
- Top Albums uses the same dark title backing as other Wrapped stories.

## v1.3.1-6c0876c

- Top Albums gives the number-one album a larger cover beside the ranking. Smaller windows show all ranks in a single compact list.
- Time Machine updates the heading to match the selected listening year.
- Wrapped’s signup screen links to Lyssna’s Privacy Policy and Terms of Service.
- Wrapped plays Spotify’s 2026 audio clips for Listening Age, Sound Status, Listening Place, Artist Cards, the Wrapped Twin intro, and Time Machine. The clips follow Spotify’s volume.

## v1.3.1-9c90523

- Wrapped checks song starts for interludes, including starts matched to Spotify previews. When an interlude is detected, playback starts one sung line further in when available.
- Wrapped’s final screen offers site signup, Discord signup, and login. Choose an option to open it in your browser and connect Spotify after approval.

## v1.3.1-9082213

- Use `lyssnaWrappedPlaylists.add("Playlist name")` to fill an open slot in the current recap. An optional Spotify playlist link attaches its cover and opens the playlist from the ranking.
- Top Albums uses a compact list with aligned ranks and covers, white titles, and muted artist credits.
- Listening Place ambience uses a quieter volume curve. Artist card packs start playing their soundtrack before you open them.

## v1.3.1-54bad33

- Use `lyssnaWrappedPlaylists.remove(rankOrTitle)` in Spotify DevTools to hide a playlist for the current recap. The next ranked playlist fills the gap when available. Use `lyssnaWrappedPlaylists.reset()` to restore the ranking.
- Listening Place assigns Spotify’s volume to scene audio before it plays and follows volume changes.
- Both faces of Wrapped artist cards carry the flip button. The control turns with the card and no longer keeps a ring after clicking.

## v1.3.1-54b954a

- Wrapped recap cards show their text while artwork loads. Downloads still use full-resolution PNGs.
- The artist ranking and recap cards use Spotify’s ranked artist data so short names like NF appear in their original positions.

## v1.3.1-26f5102

- Wrapped artist videos sit slightly lower, with more space below the progress bar.

## v1.3.1-d97100d

- Wrapped artist cards are about 40% larger when space allows. The foil and both faces flip together, and the flip button is on the card. Swiping to the next artist still plays their track.
- Random Wrapped song starts can skip an interlude and begin at the next synced lyric.
- Settings uses distinct notices for confirmations, warnings, and errors. Results like diagnostic log exports stay visible above the footer until dismissed or you leave the page.

## v1.3.1-c803c8f

- **Sign in** in Settings and **Sign up now** in Wrapped open Lyssna in your browser on the first click. Spotify connects once you approve.

## v1.3.1-5248a0c

- Listening Place plays Spotify’s scene video and ambient audio. Drag a song toward the center to hear it.
- Wrapped artist packs use Spotify’s pack artwork, portraits, and stats on both sides of each card.
- Review conversations use Lyssna’s live link policy for clickable addresses.

## v1.3.1-b0283d8

- **Ask DJ** closes as soon as you submit. If the request starts DJ, Spotify’s intro plays while the plugin queues your request.

## v1.3.1-ac8c197

- Review and Sync feedback reopen the selected submission after a Spotify refresh or restart. What’s New remembers its selected tab.
- Changes-requested entries in Review History move up when the plugin sees new activity in their conversations. Approved entries use their approval dates.
- Lyssna’s playbar controls show Spotify-style tooltips. The spectrogram toggle sits at the far left of the controls.
- **Load audio** uses the editor’s button style in its existing spot.

## v1.3.1-726d24f

- Conversation timestamps follow the author’s name. The yellow **Changes requested** status appears beside **Show submitted lyrics**.

## v1.3.1-9b094dd

- The review conversation fills the available sidebar height while leaving room for the reply box and review controls.

## v1.3.1-f8cd07b

- The review sidebar puts comments and review notes in one chronological thread with profile pictures and timestamps.
- Select and copy review messages. Approved Lyssna, Spotify, Genius, Apple Music, and YouTube links open in your browser.

## v1.3.1-cc9ee8b

- Drag Spotify from the top edge while Lyssna Settings is open.
- When automatic Lyssna sign-in is unavailable, Settings and Wrapped offer **Use a code instead** as a separate action.
- Wrapped shows load errors and a retry button on the start screen.
- Listening Place can play a video from a direct URL or a Spotify manifest when the recap supplies one.

## v1.3.1-e75b2e5

- The Wrapped finale says Lyssna Lyrics Wrapped is planned for signed-in users in 2027. Select **Sign up now** to create and connect a Lyssna account.
- Wrapped and account settings can pick up browser approval automatically when the Lyssna sign-in API is available. The existing copy-and-paste flow is available while the new endpoint is rolled out.

## v1.3.1-381f825

- Clicking while Minutes Listened counts up reveals the final total. The next click advances to the next story.
- Wrapped uses 50% opacity for the Kawarp effect behind lyrics.
- Wrapped prepares story downloads on hover or focus and saves recap cards from their existing previews.

## v1.3.1-7efacf3

- Wrapped ends with a Lyssna thank-you screen, a signup link for signed-out listeners, and a note about plans for Lyssna Lyrics Wrapped in 2027.

## v1.3.1-d8bdfdf

- Wrapped uses 25% opacity for the Kawarp effect behind lyrics.

## v1.3.1-37b35a5

- Minutes Listened changes badges at 500, 2,000, 10,000, 50,000, and 100,000 minutes and pauses briefly at each count.
- Wrapped story headings and counters use the wider Spotify Mix title font. The lyrics panel uses the Lyrics view’s Kawarp effect at 75% opacity.
- Downloads show Spotify’s logo and Wrapped address with a smaller Lyssna credit in the card’s accent color.

## v1.3.1-aefd08e

- Wrapped plays the opening song again and keeps the soundtrack going across stories without their own song.
- Top Albums puts the rank and artist on each album card, with color accents for the rankings.

## v1.3.1-aab9e51

- Listening Place songs respond to dragging after you revisit the scene. You can also drag from either song card.
- Artist greetings have a softer frame and drive the visualizer with their audio. Skipping a greeting resumes the interrupted song when the next story has no soundtrack.
- Wrapped stops carrying a section’s soundtrack into unrelated stories without music.
- The Wrapped playlist save button is centered. The Audio Twin recommendation can be saved to Liked Songs and shows when it’s already saved.
- Time Machine fits more years on one row in wide windows. Album and artist stacks no longer show a focus rectangle around the whole deck.
- The translucent Wrapped lyrics panel uses a subtle Kawarp animation based on the current cover art.
- Downloaded cards label the recap data as Spotify Wrapped and credit Lyssna in a smaller footer.

## v1.3.1-2a882a9

- Opening a playlist or another Spotify view pauses Wrapped. Use Resume Wrapped above the player to return to the same story.
- The save button shows the Wrapped playlist’s name and checks whether it is already in Your Library.
- Ranking cards fit shorter windows, the last lyric stays at the bottom of the lyrics panel, and artist greetings keep the full video frame in view.
- Listening Place songs brighten and play as you move them toward the center. When a recap includes scene audio, it plays between songs.

## v1.3.1-0320bb1

- The artist greeting fades out when it ends and brings back the song from where it paused. Select Replay artist message to watch it again.

## v1.3.1-3ced82e

- The boat Listening Place fills the Wrapped view. Drag or use the arrow keys to look around, then select either song in the scene to play it.

## v1.3.1-cae710e

- The Wrapped artist greeting uses the full available height and hides the browser’s video controls.

## v1.3.1-3b0a087

- Wrapped plays the artist greeting and pauses Spotify’s soundtrack while the greeting is open. The voice follows Spotify’s volume.
- Drag between the two Listening Place songs to switch tracks. The story plays a background video when the recap includes one.

## v1.3.1-1a0b803

- Fixed switching playback back to This computer in the classic device picker. Devices Spotify reports as unavailable are disabled.

## v1.3.1-d8874c2

- Wrapped shows the track’s cover art as a softly blurred backdrop when Canvas is unavailable. The artwork drifts and rotates gently, and stays still with Reduce Motion.

## v1.3.1-29de4ea

- Now Playing aligns to the first audible lyric when a Wrapped preview starts mid-line.

## v1.3.1-a5484c6

- The Now Playing lyrics card follows the preview cue when a Wrapped track starts or loops.

## v1.3.1-d5dc4cb

- Now Playing jumps to the current lyric when Wrapped starts a track partway through.
- Wrapped gives the second- and third-place songs 16 seconds each before auto-advancing.

## v1.3.1-78ce535

- Wrapped fetches a fresh recap each time you select Get Started. The update removes recaps saved by earlier Canary builds.

## v1.3.1-1b4a0de

- Wrapped shows lyrics in Now Playing when its sidebar is open and lyrics are enabled. Closing the sidebar restores lyrics in the recap.
- The Now Playing lyrics card sits below the track header on newer Spotify layouts.

## v1.3.1-c53f5cd

- Wrapped saves your recap on this device so you can replay it after restarting Spotify without fetching it from Lyssna again.

## v1.3.1-1e1e296

- The Wrapped button disappears when Spotify reports that the recap is unavailable.

## v1.3.1-46437ac

- Spotify content stays covered at Wrapped’s rounded corners.

## v1.3.1-3321aa5

- Spotify’s search dropdown appears above Wrapped while it’s open.

## v1.3.1-21d3b7b

- The Wrapped logo makes one slower turn on hover or keyboard focus.

## v1.3.1-fca6820

- The Wrapped logo spins in place while the label expands to its right.

## v1.3.1-136688e

- The Wrapped logo rolls smoothly as the Search-bar button expands and contracts.

## v1.3.1-1d83abf

- The Wrapped button beside Search uses Lyssna’s green.
- The Wrapped intro explains how the server uses your Spotify session token. Select Get Started to load the recap and show the story controls.

## v1.3.1-07f42ff

- Wrapped has a Lyssna button beside Spotify Search. The logo rolls to reveal the label on hover or keyboard focus.
- Home appears inactive while Lyrics or Wrapped is open. Selecting Home returns to Spotify’s Home page.

## v1.3.1-7cc109f

- Album covers and artist cards now slide smoothly into place as you swipe. Longer album titles stay below the stack without moving it.
- The Wrapped visualizer bars meet the outside of the ring.
- Listening Place uses Spotify desktop search for tracks missing from the recap.

## v1.3.1-4a20c7a

- The Top Artists pack tears open to reveal a swipeable stack of foil cards with round artist portraits.
- Album covers and artist cards can be dragged across the Wrapped panel in any direction. Dismissing the last one advances the story.
- Listening Place finds its featured tracks through Spotify desktop search when the recap only includes their names.

## v1.3.1-2744945

- The Wrapped genre visualizer bars keep an even width as their heights move with the music.

## v1.3.1-03faf60

- Wrapped closes when you open Lyrics, the TTML editor, fullscreen lyrics, or navigate to another Spotify view.

## v1.3.1-786a90b

- Open a Wrapped artist card pack, swipe through your top artists, and flip each card to see its featured track and available listening stats.
- Listening Place plays its two featured tracks in order, highlights the one playing, and keeps the second playing until you move on.

## v1.3.1-9a91c74

- Drag each Wrapped album cover away in any direction to reveal the next, all the way to the end of the stack. The album arrows and dots are gone.
- Lyssna contributor links in Wrapped open the same embed as the main lyrics view.

## v1.3.1-55760e2

- The Wrapped intro centers the Lyssna Lyrics credit and adds drifting green grooves to the background.
- Listening-minute cheers appear one at a time as badges over the count.
- Long paragraphs, including the Sound Status description, reveal faster.

## v1.3.1-2d5d22f

- Wrapped has a simpler green Lyssna Lyrics intro and shorter waits on stories that advance automatically.
- Wrapped remembers your listening-age guess when you replay the same recap on this device.
- Top Albums uses a stack of covers you can swipe or drag through. The selected album’s rank and listening stat sit below the artwork.

## v1.3.1-a8a7078

- Wrapped recap previews scale to fit so the outer cards stay fully visible.

## v1.3.1-60b873a

- Spotify Canvas stays in the background throughout Wrapped, including the track from your twin’s library. The floating card keeps the cover art.

## v1.3.1-c089c46

- Your Top Songs and Your All-Time Top Songs show personal listen counts beside the artists when Spotify supplies them. Hover over the count to see Spotify’s note when available.
- Fixed a Wrapped layout bug that stacked previous stories underneath the current slide.

## v1.3.1-cfbe4c7

- Wrapped card downloads work with translucent story colours.

## v1.3.1-2634ffa

- Browse your top albums and artists with the card controls, arrow keys, or a swipe. Artist cards can flip to show stats when Spotify supplies them, and cards can play their associated track.
- Open your top playlists directly from Wrapped when they match a playlist in your Spotify library. Pick tracks on the Listening Place story and jump between stories from the progress bar.
- Download Lyssna cards for individual results such as listening minutes, listening age, and rankings. The final recap cards scroll sideways on smaller windows.
- The listening-minute cheers appear above the count, and the number changes colour as the cheers change.

## v1.3.1-f6c0077

- Choosing a year on the Wrapped timeline now plays that year’s song in Spotify.

## v1.3.1-5cdfb48

- Top Songs slides play Spotify Canvas in the background and keep the original cover art on the floating card.

## v1.3.1-8c1a6c9

- Wrapped opens with a Lyssna Lyrics intro. Rankings start at #1, and the lyrics card no longer pushes slide content upward.
- Top Playlists can fill in missing covers from your Spotify library.
- Wrapped preloads Canvas for the upcoming soundtrack. The video slides over the cover once its first frame is ready.

## v1.3.1-02216c3

- Wrapped plays full tracks through Spotify with your usual volume controls. Each story starts at its supplied or matched timestamp when available, or at a repeatable spot near the middle. If you stay on the story, playback loops back to that spot at the end of the song.

## v1.3.1-03912f7

- Wrapped’s listening-minute count rises a little slower, and its cheers are easier to read as they pop in.

## v1.3.1-03e0513

- Wrapped preloads lyrics for recap songs, shows contributor credits, and uses a more transparent lyrics card.
- The listening-minute cheers appear one at a time as the count rises, and the active genre’s bars move with the music.
- When Wrapped falls back to the full song, it picks a repeatable spot near the middle based on the Spotify track ID.

## v1.3.1-c6ae000

- Wrapped uses Lyssna App’s translucent song card, with synced lyrics, instrumental countdowns, and the lyrics source above the track.
- Wrapped can confirm more clip timestamps by comparing changes in the preview audio with Spotify’s track analysis.

## v1.3.1-8b45e05

- Wrapped hides lone song rows from the story and keeps them in the soundtrack control.
- The Wrapped visualizer reacts to the preview audio even when a track timestamp is unavailable.
- When synced lyrics are available and a preview can’t be matched, Wrapped plays the full song from just before the first lyric.

## v1.3.1-b9a4a1e

- Wrapped shows listening-age guesses as buttons and reveals the result after you choose, including on older recap responses.
- Wrapped puts lyrics in the bottom-left corner and the soundtrack in the bottom-right. The pointer appears over controls.

## v1.3.1-bc1a48d

- Wrapped adopts Lyssna App’s story designs, with animated artwork, a visualiser ring, ranked lists, genre picks, year timelines, and downloadable summary cards.
- Wrapped can show interactive quizzes, animated stat reveals, and playlist save buttons when the recap supplies them.
- Quiet Spotify volume settings now play Wrapped clips at a lower level.

## v1.3.1-269202b

- Wrapped shows synced backing vocals alongside the lead. When a source only has plain text, Wrapped looks for timed lyrics from the other enabled sources.
- More story clips can be matched to their full tracks for synced lyrics. Click the soundtrack to play the full song in Spotify.

## v1.3.1-573125f

- Wrapped prefers Lyssna’s community word sync when it’s available and the source is enabled.
- Wrapped lyrics glide between lines and use your selected Lyssna animator, with the same wrapping and glyph spacing as the main lyrics view.

## v1.3.1-bce9ba4

- Wrapped lyrics appear as larger text in the lower-right corner. Words light up in sync when word timing is available, and nearby lines fade into the background.
- Wrapped loads lyrics while matching a story clip and loops short clips so the soundtrack keeps playing across cards that share it.
- Wrapped holds on results and summary cards until you move forward.

## v1.3.1-02d3053

- Wrapped plays Spotify’s original story clips and follows Spotify’s volume slider, including mute. Selecting a track still plays the full song.
- Three lyric lines appear in the lower-right corner when timed lyrics and a reliable clip match are available.

## v1.3.1-5f22e5f

- Wrapped plays full songs in Spotify, so the usual playback and volume controls work. Synced lyrics follow Spotify’s playhead in the story view.
- Wrapped starts songs at their story cue points when the recap includes them.

## v1.3.1-fe9d78a

- **Wrapped** opens directly from Spotify Home. If it can’t load, the recap shows the error and a **Try again** button.
- Left-click a story to advance and right-click to go back. The progress strip replaces the old arrows and count.
- Wrapped plays Spotify’s chosen excerpts when available. Clicking a track plays the full song in Spotify.

## v1.3.1-0941af3

- Wrapped plays each story’s soundtrack automatically in Spotify. Stories that share a track let it keep playing, and the music button controls automatic playback.

## v1.3.1-8f21064

- Open **Wrapped** on Spotify Home and choose **Load from Spotify** to view your recap with your current Spotify session. File import is still available.

## v1.3.1-7efac47

- The uncurated notice clears on refresh when lyrics are approved without changing the revision.

## v1.3.1-ad1514e

- Open **Wrapped** on Spotify Home to import a recap exported from Lyssna App. Browse the stories and play their tracks in Spotify. The imported recap stays on your device.

## v1.3.1-a2f3087

- TTML Creator finds Genius lyrics by any of the song’s co-credited artists. **Open Genius in browser** opens the matched lyrics page when Genius finds one.

## v1.3.1-1abf2a0

- Animated covers render on canvas and stream from Apple on compatible clients. Lyssna looks up the next album’s artwork ahead of time.
- TTML Creator honors **Prefer Apple Word Sync** when it opens or resets a draft. The source button names the current source when the draft matches it.

## v1.3.1-6af36e0

- The top reviewer who isn’t already credited as a contributor appears second in the lyrics avatar stack.

## v1.3.1-a184280

- Open update notices and their Details dialogs refresh when a newer build is available. Stable and Beta check every five minutes. Canary checks every two minutes.

## v1.3.1-0059ef2

- Review History sorts loaded entries by decision time, newest first.

## v1.3.1

- **Resend revised lyrics from Creator.** After a reviewer requests changes, **Submit to Lyssna** updates your existing submission and sends it back for review.
- **Review replies and revised syncs in Spotify.** Open **To review** in Sync feedback to see submitter replies, new revisions, and previous reviewer notes. Opening a pending submission claims the review lock when available. Notifications clear after a decision.
- Feedback rows use cover art from the submitted Spotify link when available. Notification rows omit the “Unread” label.

## v1.3.0-6a2cf74

- Resubmissions and submitter replies appear under **To review** in Sync feedback. Open them in the Review sidebar to see past reviewer notes and comments. Opening a pending submission takes the review lock if it is available.
- Review notifications stay in **To review** until a decision. Feedback rows show cover art from the submitted Spotify link when available and drop the “Unread” label.

## v1.3.0-aa901e3

- After a reviewer requests changes, submitting your revised lyrics from Creator updates your existing submission and sends it back for review.

## v1.3.0

### Highlights

- **What’s New and sync feedback.** Spotify’s bell now opens a resizable sidebar for new releases and Lyssna feedback. See what reviewers asked you to change, click a timestamp to jump there in the TTML editor, and use **Resend for review** to update the same submission.
- **Smoother syncing and recording.** The Creator playhead stays put when paused and responds immediately to seeks across Spotify playback, recorded audio, and imported files. New recordings compensate for Spotify’s volume slider before saving audio or drawing the spectrogram, so you can keep Spotify at a comfortable listening volume.
- **Live reviewer status.** The Review queue shows who’s working on each submission and updates as reviewers open or release it. **Approve with edits** starts from the submitted revision and preserves the original timing when applying a text-only correction directly.
- **Choose the sync you want.** Turn on **Prefer Apple Word Sync** to prioritize Apple Music’s word timing. When both versions are available, switch between Apple Music and the Lyssna community sync from the credits. Your choice is saved per song. **Display uncurated lyrics** also lets you see pending Lyssna syncs, clearly marked in the credits.
- **Ask DJ by text or voice.** Right-click DJ in Your Library, the blue DJ button, or the DJ sidebar. Type what you want to hear or speak an English request. Voice is transcribed on your device and sent to Spotify as text.
- **Seasonal effects and instrumental Canvas.** Winter songs get music-reactive snow, and New Year brings a countdown to local midnight followed by fireworks. Instrumental tracks with a Spotify Canvas get a full-height video framed by a backdrop drawn from its colors.

### More changes

#### TTML Creator

- Genius starts looking up sections when the editor opens. Matching sections and duet assignments fill in on untouched drafts started from syncs that have no sections. Starting an empty draft from Genius keeps its sections and singers too.
- **Sections from Genius** assigns duet sides in existing drafts. Section and singer changes alone keep the regular lyrics view when you close the editor.
- **Fix “ing” splits** moves the preceding consonant into an existing **ing** or **in’** segment and shifts the timing boundary up to 50 ms earlier. It skips splits after a vowel.
- Timing shortcuts can move an earlier line’s end back even when it already has an end time. The playhead moves smoothly over the waveform and spectrogram on high-refresh displays.

#### What’s New and Review

- **Spotify releases** has square artwork and aligned Save and Play controls. Right-click music for Spotify’s menu, with a fallback for playback, queue, library, and link actions. Artist names open artist pages, release type labels open the album or single, and long artist lists stay on one line.
- The bell badge includes unread approvals. **Changes requested** appears first, **Approved** has **Mark all as read**, and change requests stay unread. You can also mark individual eligible notifications as read and load older unread items. Self-approved uploads are omitted from the approvals list.
- Feedback details show cover art and the reviewer’s name and avatar when available. Click the reviewer to open their profile inside Spotify. Timestamps in reviewer comments are clickable in Review and Sync feedback.
- Reply to the reviewer directly in **Sync feedback**. Jumping to a timestamp keeps neighboring lines visible in the editor.
- Reviewers can release a submission or take over from another reviewer. The submission preview shows your latest edits, **Original lyrics** toggles the regular lyrics, and **×** closes the preview.

#### Lyrics and appearance

- The sync switch sits below contributor credits and scrolls with them when the footer is unpinned. Apple Music is only offered there when it has word timing. Cached Apple Music lyrics stay available when new lookups reach the daily limit.
- Apple Music syllables stay joined when one of the timed spans also contains a preceding word. This keeps words like **together** from displaying as **to gether**.
- Animated covers are on by default. Older Off values reset once because prior builds stored the default and manual choices the same way. Visible animated backgrounds can run at up to 60 fps while Spotify is unfocused, subject to your frame-rate setting.
- Snowflakes spin and keep falling while paused. **Enable seasonal effects** is on by default under **Effects**. **Reduce Motion** hides snow and fireworks. Admins can override winter classification under **Tools → Account**.
- Instrumental Canvas keeps the song details and the instrumental message over the video. Album art appears if Canvas is unavailable.
- The fullscreen seek bar grows on hover or drag, and its timestamps use your lyrics font. The fullscreen button sits beside Settings and points inward when fullscreen is active. The playbar highlights the active Lyrics or Creator view.

#### Spotify and Settings

- **Random** playlist sort reshuffles browsing and playback order when you open a playlist or select Random again. The active track is highlighted with a play or pause button. Back and Forward retain the existing order. Turn it off under **Spotify Tweaks → Playlists**.
- **DJ prompting** is on by default in Spotify Tweaks. A request from Your Library starts DJ if needed. The first voice request downloads about 55 MB for on-device recognition, and the dialog shows a microphone level meter while listening.
- **Ask DJ** prevents overlapping submissions. Diagnostic exports show when a DJ request was dispatched, with no prompt text or transcript.
- When a request starts DJ from Your Library, Ask DJ lets the opening narration finish before sending it.
- Lyssna song and profile embeds show a shimmer while loading. Profile search docks beside the navigation controls. **Listen on Spotify** closes the embed once Spotify accepts the request. Drag Spotify’s title bar while an embed is open, or use the header in Lyssna dialogs like Settings and Ask DJ.
- Settings sections have icons. **Build Channels** opens above the footer version, with long build names shortened so **Switch** and **Remove** stay beside them. Hover to see the full name.
- Welcome and update dialogs include Discord, Ko-fi, and GitHub links. GitHub is also in the Settings footer.
- Accept the [Terms of Service](https://lyssna.org/terms) and [Privacy Policy](https://lyssna.org/privacy) to start Lyssna Lyrics. If you decline, you can reopen them from Spotify’s profile menu. Active installs contribute to Lyssna’s aggregate online count.

## v1.2.2-7969f58

- Submitters can reply to reviewers directly in **Sync feedback**.
- Clicking a feedback timestamp keeps nearby rows visible in the TTML editor, including when it jumps inside an already open draft.
- **Ask DJ** waits for the opening narration to finish when it starts DJ from Your Library.

## v1.2.2-8eef7f4

- **Random** playlist sort highlights the active track and shows its play or pause button. The highlight follows playback as songs change.

## v1.2.2-25f8d7d

- **Ask DJ** prevents overlapping submissions and waits for Spotify to accept requests when starting DJ from Your Library. Diagnostic exports record dispatches without saving the request text or transcript.

## v1.2.2-d9d31ca

- **Display uncurated lyrics** shows the uncurated notice and contributor credit when the API serves a sync marked **Changes requested**.

## v1.2.2-04bc410

- Apple Music syllables stay joined when a timed span contains both a full word and the start of the next word. This fixes the gap in **together** on **Golden**.

## v1.2.2-1f181dd

- The TTML editor starts looking up Genius when it opens and fills in missing sections on untouched drafts started from existing syncs.
- Section and singer assignments alone no longer open a draft preview when you close the editor.

## v1.2.2-d9c926a

- Long build names end in an ellipsis, keeping **Switch** and **Remove** on the same row. Hover over a name to see it in full.

## v1.2.2-ee4a3ad

- The TTML editor adds Genius sections and duet assignments to untouched drafts started from Apple Music. Starting an empty draft from Genius keeps its sections and singers, and **Sections from Genius** assigns duet sides in existing drafts.
- Timing taps can move an earlier line’s end back even when that line already has an end time.
- Click a timestamp in review comments to jump to it. In **Sync feedback**, timestamps open editable submissions in the TTML editor at the selected time.

## v1.2.2-e857c22

- The TTML editor labels the syllable tool **Fix “ing” splits**.

## v1.2.2-608ae71

- **Fix ing splits** is available beside the syllable tools in the TTML editor. It moves the final consonant into an existing **ing** or **in’** split and shifts both timing edges up to 50 ms earlier.

## v1.2.2-350d543

- Profile embeds return to the single-row layout with navigation buttons beside the docked search bar.

## v1.2.2-3f74710

- Profile embeds keep **Back**, **Open in browser**, and **Close** above the scrolling page. The search and sort bar docks below the controls.

## v1.2.2-5ffc838

- Turn on **Display uncurated lyrics** under **Sources** to see pending Lyssna syncs. They use the usual credits layout and say **These lyrics have not yet been curated** below the contributors.

## v1.2.2-e6964b2

- Song and profile embeds use the Lyssna web app’s skeleton layout and shimmer while the page loads.
- Snowflakes keep falling and spinning while playback is paused. Their response to the music fades out.

## v1.2.2-58cb5aa

- Lyssna song and profile embeds show a web-style skeleton as soon as they open, including when navigating between pages inside the embed.

## v1.2.2-d81e9c9

- The GitHub button has tighter spacing around its star.
- The Build Channels picker is shorter with the **Back to settings** row removed.

## v1.2.2-b690b94

- **Animated covers** are on by default. Older saved Off values reset to On once because those versions saved the default and manual choices the same way.

## v1.2.2-f7896b6

- Change requests stay unread and have no **Mark as read** button in the feedback list or submission details.

## v1.2.2-ea90e6c

- **Act as** shows the individual and bulk **Mark as read** buttons in Sync feedback. Clicking either shows a read-only message.

## v1.2.2-c2fd8af

- **Build Channels** now opens in a compact popover above the version in Settings, matching the Lyssna desktop app layout.
- **Sync feedback** has a per-notification **Mark as read** action and a bulk action in **Approved**. The bulk action leaves change requests unread.
- Tier notifications name the new tier, and **Act as** labels notifications as read-only.

## v1.2.2-ae5415e

- Spotify release artist names stay on one line and use an ellipsis when they run out of space. Hover the byline to see every name.

## v1.2.2-adddb2c

- **Listen on Spotify** closes the Lyssna embed when Spotify accepts the playback request.
- In **Spotify releases**, titles underline on hover, artist names link to their Spotify pages, and release type labels open the matching album or single.

## v1.2.2-8850295

- Reviewer names match the note heading’s text size in Sync feedback.

## v1.2.2-126327a

- Lyssna embeds dim Spotify’s top bar along with the rest of the window and leave it available for dragging.

## v1.2.2-52cf052

- Spotify’s top bar is available for window dragging while a Lyssna embed is open.
- **Sync feedback** shows song covers as rows come into view.
- **Act as** reads the selected account’s submissions and unread notifications when the Lyssna API supports it. The bell shows the full unread count, and Sync feedback can load older unread entries. Acknowledging notifications is available on your own account.

## v1.2.2-67143e8

- Drag Spotify from its title bar while a Lyssna song or profile embed is open. The small grip inside the embed is gone.

## v1.2.2-20be1de

- Change-request notes show the reviewer’s name and profile picture from the submission timeline when available.

## v1.2.2-a644251

- Only the active view is highlighted in the playbar. Click Lyrics or toggle TTML Creator off to return from the editor to lyrics.

## v1.2.2-e590276

- **Sync feedback** shows change requests first and approvals below. Uploads approved by their own submitter stay out of the approvals list.
- Reviewer notes show the reviewer’s name and profile picture when available. Click either to open their Lyssna profile inside Spotify.

## v1.2.2-7196621

- The fullscreen exit icon has longer stems and tighter arrow spacing. The button highlights on hover and clears the highlight when the pointer leaves.

## v1.2.2-d98a886

- Fullscreen sits to the right of Settings. The inward arrows have more space at rest and move closer when hovered. The lyrics and fullscreen toolbars no longer show a separate Close lyrics button.

## v1.2.2-fb8520e

- Right-clicking music in **What’s New** opens Spotify’s release menu. A fallback menu keeps playback, queue, library, and link actions available if Spotify’s menu fails.
- **Ask DJ** now transcribes English voice requests on your device with Whisper. The first request downloads about 55 MB for the speech model and runtime.
- The fullscreen toolbar shows inward arrows when fullscreen is active. The seek bar grows on hover or drag, and both timestamps use your lyrics font.
- Animated artwork can run at 60 fps in visible Spotify windows, including when another app has focus. The animation frame-rate setting still applies.

## v1.2.2-08e6e51

- Winter status saves directly from the dropdown under **Tools → Account**. Refreshing a saved mark bypasses stale lyrics cache entries, and the Lyssna song’s seasonal data takes priority when listening with Apple Music lyrics.
- **Sync feedback** has a **Play song** button. Clicking a timestamp seeks while keeping your current view and the full comment visible.
- The **What’s New** bell counts unread Lyssna notifications, including approvals. Use **Acknowledge** in Sync feedback to clear them.
- Right-clicking a music release keeps the sidebar visible and uses Spotify’s menu configuration.
- Drag overlay headers to move Spotify while settings, Ask DJ, and other Lyssna dialogs stay open.

## v1.2.2-79b3c0a

- Right-click music in **What’s New** for Spotify’s native menu. Singles that resolve to a song get the track menu, including queue, playlist, and sharing actions.

## v1.2.2-7b549ae

- Admins can mark the current song as winter, exclude it from snowfall, or restore automatic matching under **Tools → Account**.
- **Act as another user** now follows the selected account into **Sync feedback**. Admins can see that user’s review notes and change requests and open individual comment threads.
- Settings section headings have icons throughout, including Spotify Tweaks.
- **What’s New** keeps Save and Play aligned at the right edge of every release row.

## v1.2.2-b6b64e4

- Spotify’s **What’s New** bell opens a resizable sidebar and turns green while it’s open. Browse, play, and save Spotify releases with square artwork.
- **Sync feedback** shows reviewer notes and comments on your submissions. Click a timestamp to jump to that spot, edit the submitted sync in Creator, and use **Resend for review** to update the same submission.

## v1.2.2-7d9a369

- **Star us on GitHub** now appears alongside Discord and Ko-fi in the Settings footer.

## v1.2.2-101e9b0

- Welcome and update dialogs are wider. **Star us on GitHub** matches the Discord and Ko-fi buttons, with an outline star that fills gold on hover.

## v1.2.2-a1ec584

- **Enable seasonal effects** is on by default. Winter songs get snowfall in season. At New Year, a countdown to local midnight gives way to fireworks. Reduce Motion turns off the snowfall and fireworks.
- Lyssna Lyrics contributes to Lyssna’s online install count. Normal API use keeps the plugin online, with an occasional ping when idle.
- Welcome and update dialogs now include the same Discord and Ko-fi buttons as Settings.
- The lyrics footer offers Apple Music only when it has word timing.

## v1.2.2-0dc3dc6

- The sync prompt matches the credit text, with even spacing between rows. **Switch?** uses the same color as contributor links.

## v1.2.2-f526301

- The sync switch sits below the lyric provider and contributor credits. It scrolls with the credits when the footer is unpinned.
- The **Ask DJ** voice button requests microphone access immediately and shows an input meter while listening. If recognition fails, it can distinguish a silent input from speech it couldn’t recognize.

## v1.2.2-6cf7f5d

- The terms prompt has even spacing above and below its buttons. Open it from the developer console with `LyssnaLyrics.showTerms()`.

## v1.2.2-21d8c56

- The terms prompt opens without a white outline around its title.

## v1.2.2-ab32cf3

- Lyssna Lyrics starts after you accept the Terms of Service and Privacy Policy. If you decline, reopen the prompt from **Lyssna Lyrics terms** in Spotify’s profile menu.
- **Ask DJ** accepts spoken requests in English on Spotify clients that support on-device speech recognition. Pause after speaking to send the transcript to DJ.

## v1.2.2-702fb62

- The lyrics footer names the alternative sync and gives it a clickable **Switch?** link.

## v1.2.2-6a66d95

- The Apple Music and Lyssna sync switch appears as muted text in the lyrics footer and underlines on hover or keyboard focus.

## v1.2.2-d7ac243

- Snowfall pulses more gently, with slower fades and smaller changes in brightness and size.

## v1.2.2-d6eb8b5

- Snowflakes render with sharper edges on large and high-DPI displays. The smallest flakes are easier to see.

## v1.2.2-b182ac7

- Snowflakes spin as they fall and pulse more smoothly with the music.

## v1.2.2-32887fe

- Snowflakes fall behind the lyrics and pulse with the music. Snowfall is on for all songs during the experiment. Turn it off under **Effects → Music effects**.

## v1.2.2-935cc77

- **Random** is highlighted as the selected playlist sort and uses Spotify’s checkmark on the right. Playlists using Random reshuffle each time you open them. Back and Forward keep the existing order.

## v1.2.2-5418961

- **Random** in the playlist sort menu gives each playlist a stable random order for browsing and playback. Select it again to reshuffle. The option can be turned off under **Spotify Tweaks → Playlists**.

## v1.2.2-f128485

- Instrumental Canvases crop less on wide screens. The backdrop uses blurred, saturated frames from the Canvas so more of its color comes through.

## v1.2.2-11bd001

- Instrumental Canvases fill the height of the lyrics view and fade into the background on both sides. The track details and “🎵 This track is instrumental, enjoy the vibes!” appear over the bottom of the Canvas.

## v1.2.2-e644585

- Opening a submission to review it marks you as its reviewer until you leave it or select **Release**. Only you can approve, reject or ask for changes while it’s yours; other reviewers see your name and can select **Take over**, which is logged.
- Review queues update live with who is reviewing each submission, without checking every 30 seconds.
- Enable **Prefer Apple Word Sync** in Sources to prioritize word-synced Apple Music lyrics. When Lyssna and Apple Music both have a sync, switch in the lyrics footer. Your choice is saved for that song.
- Instrumental tracks with a Spotify Canvas play it centered in the lyrics view, with **Instrumental** under the artist. Album art is shown if the Canvas can’t play.

## v1.2.2-c47b175

- Right-click DJ in Your Library and select **Ask DJ**. Sending a request starts DJ if it isn’t already active.

## v1.2.2-794a3fc

- Right-clicking DJ now opens a visible Ask DJ dialog. Spotify stays interactive if the dialog can’t open.

## v1.2.2-0809afd

- Right-click the blue DJ button or the Now Playing sidebar during a DJ session to send a text request. DJ prompting is on by default under Spotify Tweaks.

## v1.2.2-7ec03b9

- The Creator playhead holds its position on pause, resumes smoothly, and responds immediately to seeks in Spotify, recordings, and imported audio.
- Waveform and spectrogram markers move independently of the charts, with smoother motion on high-refresh displays.
- New Spotify recordings compensate for the Spotify volume slider before saving audio or drawing the spectrogram. Peak limiting protects boosted audio from clipping.

## v1.2.2-e0cb6f9

- Review queues show who is checking a submission. Open the submission to see when it’s available to review.
- Apple Music lookups pause until the daily allowance resets. Cached lyrics stay available during the pause.

## v1.2.2-71ba225

- **Approve with edits** uses the submitted revision as its starting point. It can resume a saved draft for that revision and keeps original timecodes for text corrections it can apply directly.
- The review preview shows your latest edits. **Original lyrics** switches between the preview and the usual lyrics, and **×** closes the preview.

## v1.2.2

### TTML Creator

- Drag the spectrogram ruler to hear audio as the playhead follows your pointer. Release to seek there and restore the previous play or pause state. Wider word-edge handles make timing easier to resize.
- Select adjacent segments on one line, then **Shift + double-click** a selected segment to merge them into one timed word. This works in the word list and spectrogram, and you can undo it in one step.
- Timing shortcuts follow the selected word, and the highlight follows the timing cursor. Pressing **Space** in a text field still inserts a space and pauses playback. Leave the field to resume with Space.
- Returning from the lyrics preview opens Creator at the playhead, even while paused. Closing Creator opens the preview when your saved draft differs from the source, even if you made no edits on that visit.
- Spotify’s volume slider and mute control now adjust recorded audio in Creator and the lyrics preview.
- The waveform walkthrough step stays above the playback controls. The recording tip appears after the walkthrough closes.

### Review

- **History** lists approvals, rejections, change requests, and reversions. **Ignore instrumentals** and **Ignore self-approved** are on by default.
- History fills the visible space automatically and loads older entries as you scroll. Placeholder rows appear while pages load. Review remembers your last tab, keeps loaded history on this device, and checks stale entries when you open them.
- Ignore pending submissions from their options menu, with an optional reason. Ignored items leave your queue and badge count. Use **Show ignored** to restore them.
- Close Review and keep working in Creator or the submission preview. Reopen Review to return to the same submission and notes, or choose **Open on site** to view the submission on Lyssna.
- Review stays open during Spotify’s handoff from another side panel and supports layouts that wrap the main view.

### Submissions, credits, and diagnostics

- Signed-in members can use **Load TTML → Submit to Lyssna** to send a file to the review queue.
- Contributor avatars stay beside the first contributor’s name when credits wrap.
- **Settings → Tools → Export log** saves recent diagnostics with Spotify and mod versions, installed extension names, and system details. Logging defaults to off on Stable and on in Beta and Canary. Your choice carries across channels.

## v1.2.1-80645af

- Fix diagnostic log exports after closing Review. Logs now include the Spotify and mod versions, installed extension names, and system details for troubleshooting.

## v1.2.1-ba58795

- Control diagnostic logging in Settings → Tools. It starts on for Beta and Canary, and off for Stable and hidden builds. Changing the checkbox saves your choice across channels.

## v1.2.1-e6da21f

- Export a diagnostic log from Settings → Tools to troubleshoot the Creator timing shortcut and Review sidebar.

## v1.2.1-090df79

- Review stays open while Spotify closes its previous side panel and docks correctly when Spotify wraps the main view in another container.

## v1.2.1-cb6568a

- Shift + double-click a selected segment in the word list or spectrogram to merge adjacent segments on that line into one timed word.
- Spectrogram edge handles are wider for easier timing adjustments.

## v1.2.1-3251567

- Drag the spectrogram ruler to move the playhead and hear the audio as you scrub. Release to seek there and return to the previous play or pause state.
- Spectrogram word edges have wider grab areas for resizing timings.

## v1.2.1-322c545

- Members can submit TTML files from Load TTML. Lyssna sends their submissions to the review queue.

## v1.2.1-42e76e6

- Step 10 of the Creator walkthrough stays above the waveform, spectrogram, and playback controls. The recording tip appears after the walkthrough.

## v1.2.1-b075997

- Creator automatically splits newly typed lyrics like `Woah-oh-oh-oh-oh` into timing segments, keeping the hyphens.

## v1.2.1-1020fb0

- Spotify’s volume slider and mute control now adjust recorded audio playback in Creator and the lyrics preview.

## v1.2.1-83339a8

- Closing Creator previews a saved draft that differs from the source, even when you made no edits during that session.

## v1.2.1-323547f

- Creator adds a space before the next word when you replace a split word's hyphen with a comma.

## v1.2.1-44574d3

- Returning from a lyrics preview opens TTML Creator at the current playhead, including while paused.

## v1.2.1-7d791f0

- Creator timing shortcuts respect the selected word and move focus forward with the timing cursor.
- Space types normally in Creator text fields and pauses playback. Leave the field and press Space again to resume.

## v1.2.1-29c6676

- Review reopens on your last tab after restarting Spotify. History keeps loaded entries on this device and checks an individual entry for updates when you open it after five minutes.

## v1.2.1-f140311

- The Review refresh button stays visible while pages load automatically. The icon spins during a manual refresh.

## v1.2.1-7dfea3b

- Review History waits until you reach the end of the loaded rows before requesting another page. You can scroll through eight skeleton rows while waiting. Page sizes adjust to the available space and how many submissions match the filters.

## v1.2.1-417296f

- Review History shows skeleton rows in the empty space until submissions fill the sidebar or History reaches the end. Larger pages and shorter pauses between requests fill filtered views faster.

## v1.2.1-8832954

- Review History fills the visible sidebar automatically and waits between page requests. Loaded history stays available when you switch tabs or close Review. Use Refresh to fetch the latest entries.
- Contributor avatars stay beside the first name when the lyrics credits wrap.

## v1.2.1-2e86110

- Review History enables **Ignore instrumentals** and **Ignore self-approved** by default. Scroll down to request another page when the filters leave the list short.

## v1.2.1-0b025a0

- Review History loads older submissions when you scroll to the bottom. Skeleton rows show while submissions load, and cover art loads as each row enters view.

## v1.2.1-d5fa62b

- Use **Ignore instrumentals** and **Ignore self-approved** under the History tab to hide instrumental submissions and approvals by the submitter.

## v1.2.1-c1e9c6e

- The Review sidebar has a **History** tab for approvals, rejections, change requests, and reversions. Open a submission to read its decision note and grade when available. Use **Load more** to browse older submissions.

## v1.2.1-eddf456

- Ignore pending submissions from the queue's options menu, with or without a reason. Ignored submissions stay out of your queue and badge count on this device. Use **Show ignored** to restore them.
- Close the Review sidebar to keep working in TTML Creator or the submission preview. Reopen Review to return to the same submission and notes.
- Choose **Open on site** in Review to open the submission on Lyssna.

## v1.2.1

### Review

- Review docks in Spotify’s right sidebar on Windows and macOS and stays open while you browse. Drag the divider to resize it. Review shares its saved width with Now Playing, Queue, and Spotify’s other docked right panels.
- Opening Review closes the active Spotify right panel and clears its toggle. Closing Review leaves the sidebar clear. Opening another Spotify panel closes Review.
- The Review button shows the number of pending submissions across Priority and Backlog. Album covers appear in the queue and submission details.
- **Play song** opens the synced lyrics preview with your current edits. **Open in editor** loads the submission in TTML Creator. Instrumental submissions can be reviewed without a lyrics file.
- Right-click a line or word in Creator or the preview to add a timestamped quote to your decision note. You can also drag lines from Submitted Lyrics or the changes list. The note grows as you type.
- **Approve with edits** approves the original submission, then submits your corrections as a separate revision under your signed-in account. Review keeps matching edits available after you close Creator. Use **Resume saved draft** after reloading Spotify.

### TTML Creator

- Play and pause respond immediately. Seeks update the playhead as soon as they take effect, and large drafts scroll more smoothly during playback and editing.
- Copy selected lines or sections as plain text with **Ctrl+C** or **Cmd+C**. Right-click a section heading and choose **Select section** to copy it whole.
- Merge a word or syllable with the next one from its context menu. Split a whole draft into syllables or split Japanese lyrics by character. Review Genius lyric fixes and section tags separately.
- Creator fills available Spotify track details, including ISRC, release date, track and disc numbers, and label. Songwriters come from Apple Music, with Spotify’s Lyricists as a fallback. Creator preserves your metadata edits and omits artwork URLs from TTML exports.
- Closing Creator without edits keeps your current lyrics. The draft preview opens automatically when your edits differ from the source.

### Lyrics and settings

- **Apple Music Style** joins the animator presets. A highlight sweeps across short words, and sustained words get a subtle ripple. **Lyssna (Legacy)** now sits below **Bouncy Lyrics**.
- Experimental word sync groups parenthesized vocals that span multiple lines into one backing vocal. It preserves each part’s timing and adds missing commas at the joins.
- Lyssna can pull writer credits from the song record when the lyrics file leaves them out. Apple Music and Spotify can fill in missing names.
- Lyrics and Settings use slim scrollbars that appear when you hover nearby. Pinned credits sit below the lyrics scrollbar, and dragging responds from the first press.
- The Settings footer returns with Discord, Ko-fi, and a version button that opens **Build Channels**. Liquid Glass also applies to update prompts, onboarding, pickers, and Creator popups.
- Beta and Canary show the full release notes in-app when they receive a Stable release.

## v1.2.0-050ce07

- Opening Review closes Queue, Connect, Now Playing, or any other active Spotify right sidebar. Closing Review leaves the sidebar clear.

## v1.2.0-0ebdbda

- Review shares its width with Now Playing, Queue, and other docked Spotify panels. Resize any of them to set the width for the others.

## v1.2.0-9d8dbb6

- Dock Review beside Spotify’s main view on macOS so the panel resizes the page as you drag its divider.

## v1.2.0-77988c4

- Right-click lines or words in TTML Creator to add timestamped quotes to the open review for that song.
- Keep the review comment menu available when you leave Creator and view the draft preview.

## v1.2.0-b2b0dc6

- Approve with edits now recognizes a changed Creator draft for the same song and keeps it available after you close Creator. Use Resume saved draft in Review to recover a correction after reloading Spotify.

## v1.2.0-5d7630a

- Right-click a lyric in the review preview to comment on the line or word. The decision note gets a timestamped quote and is ready for your feedback.

## v1.2.0-dfb863d

- Keep your current lyrics when you close TTML Creator without edits. Open the draft preview automatically only when your changes differ from the lyrics source.

## v1.2.0-2ede60d

- Fix Ctrl+C copying selected lyric lines and sections in TTML Creator when Spotify intercepts the key press.

## v1.2.0-3375aa2

- Play song in Review opens the synced TTML Creator preview on the Lyrics page, including any edits you already made in the editor.
- Press Ctrl+C or Cmd+C to copy selected lyric lines as plain text. Right-click a section heading and choose Select section to copy the whole section.
- Opening Review closes Spotify’s Now Playing View and clears its playbar button.

## v1.2.0-16eba48

- Play song in Review starts playback and opens the Submitted lyrics preview. Use Open in editor to edit the submission.

## v1.2.0-1f0d9dd

- Let decision notes grow as you type and drag lyrics from the review preview or changes list into a note as quotes. Timed preview lines include their timestamps.

## v1.2.0-bcb4fab

- Drag the divider beside Review to resize the sidebar. The divider also supports arrow keys, and Review remembers its width.

## v1.2.0-26b3caa

- Give Review a simpler sidebar layout with Spotify-themed colors, lighter header controls, and the same gap from the main view as other panels.
- Close Review automatically when you open another Spotify sidebar, including Connect, Queue, Now Playing, and Friend Activity.

## v1.2.0-179c067

- Dock Review in Spotify’s right sidebar. It stays open while you browse or leave TTML Creator and reopens after a restart if you left it open.
- Show album covers in the review queue and on submissions. The top-bar button shows how many submissions are waiting across Priority and Backlog.
- Approve with edits publishes the original submission, then sends your corrections as a separate revision under your signed-in Lyssna account. If the correction fails, retry it from the review sidebar.

## v1.2.0-dcfa5ba

- Reduce stalls during TTML Creator playback by keeping word controls near the viewport and suspending layout for the Spotify page covered by the editor.

## v1.2.0-806bb4c

- Open the review queue in TTML Creator. Play a lyric submission to open its draft while listening. Instrumental submissions are labeled in the queue and can be approved, rejected, or sent back for changes without a lyric file.
- Merge a word or syllable with the next one from its context menu. Split a whole draft into syllables or split Japanese lyrics by symbol in one step.
- Review lyric fixes and section tags separately in the Genius menu. Artist-only headers become verses credited to that singer, and long lines wrap in the review panel.
- Keep drafts with 150 or more lines responsive by drawing word controls only near the visible area.
- Retry uploads without Apple Music credit when Lyssna rejects the credit because Apple supplied line sync.

## v1.2.0-feda33d

- Bring back the original Discord and Ko-fi outline shapes, fit them to the filled logos, and make the footer buttons shorter with 24 px icons.

## v1.2.0-247b4e9

- Give the Settings footer about 50% more height and match the visible size of the outline and filled Discord and Ko-fi logos.

## v1.2.0-57620f5

- Refine the Discord and Ko-fi outlines so both logos read more clearly at footer size.

## v1.2.0-854172e

- Enlarge the Discord and Support us on Ko-fi buttons. Their outlined logos fill with brand colors on hover or keyboard focus.

## v1.2.0-76f2750

- Soften the outline around the Settings tabs.
- Use the official Discord and Ko-fi logos in the Settings footer. The buttons have a light outline and fill on hover or keyboard focus.

## v1.2.0-4eb994a

- Bring back the Settings footer with Discord and Ko-fi on the left and the version on the right. Click the version to open Build Channels.

## v1.2.0-f745ea3

- Keep quick words still in Apple Music Style while the glow sweeps across. Sustained words get a subtle ripple through the letters.

## v1.2.0-39fd655

- Reduce the delay in Apple Music Style so the gentle rise and fall follows the timing of each word more closely.

## v1.2.0-46c20b1

- Smooth the Apple Music Style lift on quick words and let the motion settle naturally between words and at the end of a line.

## v1.2.0-f297c9a

- Give every word in Apple Music Style a gentle rise and fall. Syllables in the same word move together.

## v1.2.0-2f57e62

- Smooth out Apple Music Style. Short words stay in place as the highlight passes through, and held notes glide gently.

## v1.2.0-f37b8e9

- Add Apple Music Style as the second animator preset, with a soft highlight through each word and a glow on held notes. Move Lyssna (Legacy) below Bouncy Lyrics.
- Apply Liquid Glass to update prompts, migration and welcome dialogs, source and font pickers, and Creator popups.

## v1.2.0-fe3dcf8

- Give the Settings tab strip a clearer border on all sides.

## v1.2.0-e6026bc

- Align the Settings scrollbar track with the first visible card and mirror the top clearance at the bottom.
- Make the overlay scrollbar follow the pointer from the first press and keep tracking if you drag outside the gutter.

## v1.2.0-0f6afdf

- Brighten the scrollbar thumb on hover and dim it while held. Center the lyrics scrollbar vertically when credits are pinned.
- Make Build Channels follow the Liquid Glass toggle. Remove corner lighting from Settings and Build Channels.

## v1.2.0-84b88ad

- End the lyrics scrollbar above pinned credits. Credits that scroll with the lyrics stay within its range.
- Align the Settings scrollbar with the bottom of the tabs and center its thumb in the side gap. Keyboard focus highlights the thumb instead of outlining the track.

## v1.2.0-e0dbec3

- Move the overlay scrollbar thumb farther from the edge, reveal it from a wider area, and keep the regular pointer over it.

## v1.2.0-5594e42

- Lowercase only the first character of each continuation joined into a backing vocal.
- Give the lyrics scrollbar a small edge inset, a wider hover area, and a softer fade. Settings uses the same overlay thumb, with no arrows or scrollbar gutter.

## v1.2.0-763e2b9

- Group parentheses that span several lines into one backing vocal in experimental word sync. Insert missing commas at the original line breaks while keeping each part timed to its source line.

## v1.2.0-262eb70

- Move the lyrics scrollbar to the right edge and reveal its thumb when you hover nearby. Lyssna’s other scrollbars show only the thumb.
- While uploading as another Lyssna account, show its avatar in Spotify’s profile button. Choose **Stop uploading as** from the profile menu to switch back.

## v1.2.0-3b92380

- Show play and pause feedback immediately in Creator. Rapid presses keep the final playback choice, and the playhead updates as soon as a seek takes effect.
- Reduce rendering work during playback and batch draft saves during quick edits.
- Add a thin, translucent scrollbar to the lyrics view. Drag it to browse the song.

## v1.2.0-63d18f0

- Omit cover artwork URLs from Creator’s TTML metadata.
- Keep Creator’s header buttons right-aligned when the toolbar wraps.

## v1.2.0-1c6f259

- Fill available Spotify track and release details in Creator’s TTML metadata, including ISRC, release date, track and disc numbers, and label.
- Fill Creator’s songwriter field from Apple Music, with Spotify’s Lyricists as the fallback. Existing metadata edits are preserved.

## v1.2.0-54789d0

- Show songwriter credits from Lyssna’s song record when its lyrics file leaves them out. Use Apple Music or Spotify credits when the selected source has no writers.

## v1.2.0

### Recording and spectrograms

- **Sharper live spectrograms.** Live Spotify captures use the same frequency analysis as imported audio, with finer time and frequency detail. Zoom in to see transients more clearly. Replaying a captured section preserves the detail already saved.
- **Record at your listening volume.** Lyssna applies gain before converting quiet captures to 24-bit audio. Video capture is minimized during Spotify screen sharing and its output is disabled once Lyssna verifies the Spotify window.
- Audio capture keeps saving while compression runs in the background, reducing recording gaps when Spotify lags. Open **Saved audio → Skip to missing** to jump to the next unrecorded section.
- The spectrogram gain slider now centers at **0.5×**. Choose a palette or edit its color stops, preview the gradient, and export PNGs with those colors.
- If you have older spectrograms saved, Lyssna offers to clear them once so you can regenerate them at the new quality. The cleanup keeps your recordings and lyrics.

### Spotify Local Files

- **Open lyrics and Creator for local tracks.** Import TTML or LRC, save a draft per track, or match the recording to look up lyrics and submit a sync by ISRC. Confirm a suggested match, paste a Spotify track link, or enter a known ISRC.
- Play unavailable Spotify playlist tracks using a verified local replacement. Playback continues in the playlist’s displayed order, with the source playlist and current row highlighted. Row numbers stay visible until you hover or focus the playback control.
- Embedded local covers now supply the artwork and background colors. Lyssna can also recover the cover from Spotify’s playbar or use an animated placeholder palette when artwork is missing. Up Next uses alternate art or a placeholder if its image fails.

### Lyrics, translations, and credits

- Choose a source for the current song from the lyrics toolbar. Lyrics reload as soon as you select it, even with a Creator preview open. The refresh icon spins while loading. **Clear Cache** also resets per-song source choices and checks for fresh lyrics.
- lrc.red is enabled by default. Its word sync can take priority over line-synced Apple Music lyrics, and parenthesized lines and timed backing vocals keep their order and spacing. Lyssna can also fetch Spotify lyrics directly and check alternate ISRCs and recording lengths when looking up Apple Music syncs.
- **Show translations** uses Google Translate for online lyrics with missing translations. Supplied translations also appear in Space Gravity and Reviewer and survive estimated word timing.
- Lyssna’s romanization engine reads Japanese in context and preserves word timing. The lyrics view follows the latest lead vocal, so backing vocals can animate without pulling the lyrics away from it.
- Community contributors appear first. Apple Music receives sync credit when its timing is retained and can supply missing songwriter names while you use another source. The pinned footer defaults to **No Writers** and includes **Written by** at the bottom when all lyrics fit on screen.
- Spotify Canvas shows a still frame when lyrics open while paused. Album art fills in while Canvas loads. Instrumental tracks get a message in your lyrics font, and an approved lyric upload clears the instrumental mark.
- Request lyrics from the missing-lyrics screen. Submissions can include alternate ISRCs and artwork from local tracks.

### TTML Creator

- **Preview live edits in Cinema or the lyrics pop-out with Creator still open.** Both views follow Creator playback, and playback redraws were reduced when using the editor and pop-out together.
- Review proposed Genius changes before applying them. Edit section headings, pick common section names, carry singers into new sections, and edit or time parts of romanized readings. Draft and backing-vocal actions are available in the combined editor view.
- Imported commas and other trailing punctuation stay attached to the preceding word. Undo and redo shortcuts work again, and advancing with G or H keeps the next word visible. The playhead freezes on pause and timing highlights respond immediately.
- Space pauses and resumes the audio selected in Creator. Spotify stays paused while Creator uses recorded or imported audio.
- Creator toolbar buttons show labels when there’s room. You can clear the draft or reset it to the best available source, with undo for a reset. Creator tells you when it’s already showing the source.
- Successful submissions close Creator and return to source lyrics. Approved lyrics refresh immediately and show a short confetti burst. Upload errors keep Creator open and show a centered red notice with a brief shake. Both animations respect reduced motion.

### Settings and Spotify Tweaks

- Settings groups related controls into sections and puts short toggles side by side when space allows. Search results show their tab and section. Effects and Advanced each have their own tab, and hidden settings can be edited directly in **Manage Hidden Settings**.
- **Build Channels** opens from the button left of Search Settings. Saved hidden builds appear below Canary and can be switched to or removed. The key field is always visible in the popup.
- New users can choose Lyssna’s suggested Spotify Tweaks before Welcome. Existing users can keep their tweaks or disable them. **Enhance Spotify Performance** stays on either way.
- **Copy/Share** includes track ID, ISRC, song and artist, clean link, and embed. Copy actions also work when Spotify skips the menu for an unavailable track. Profile menu cleanup, playlist covers, folder selection, and playlist search work with Spotify’s updated menus.
- The Tools tab preloads your profile and refreshes it in place. Admins can search for an upload account by name or ID and stop uploading as that account from the same row. **Add ISRC Links** sits beside Profile.
- Canary update notices show the changes from each skipped build. Stable startup can use a previously saved manifest when a fresh one is unavailable.

## v1.1.0-25fe0a7

- Make Space pause and resume the audio selected in Creator. Keep Spotify paused while Creator uses recorded or imported audio.

## v1.1.0-623e874

- Remove the top-left glow from the Build Channels popup.

## v1.1.0-42f00d0

- Put the Build Channels button to the left of Search Settings.

## v1.1.0-6309b05

- Move Build Channels beside Search Settings and remove the settings footer.
- Widen Build Channels, list saved hidden builds below Canary, and keep the hidden build key field visible.

## v1.1.0-3568e78

- Put matching accounts beside the admin search field. Include the account name on the stop button.

## v1.1.0-a9be0dd

- Put the admin upload account search beside its label in Settings.

## v1.1.0-ae11d11

- Keep “Written by” with the pinned footer when all lyrics fit on screen.

## v1.1.0-f8bdf05

- Briefly shake Creator upload errors when they appear, unless reduced motion is enabled.

## v1.1.0-2a20e16

- Add a red glow around Creator upload errors so they stand out against the editor.

## v1.1.0-eec63ae

- Raise Creator upload errors by 40 pixels to clear the playback controls.

## v1.1.0-2e647bc

- Center upload errors in the Spotify window while keeping Creator open. Raise successful upload notices by 20 pixels.

## v1.1.0-d7863c2

- Center Lyssna upload confirmations in the Spotify window. Show a short confetti burst when an upload goes live unless reduced motion is enabled.

## v1.1.0-afd5bc9

- Put Copy ID, Copy ISRC, and Copy Song Name & Artist first in Copy/Share, followed by Copy Clean URL and Embed.

## v1.1.0-eb2cd17

- Use Google Translate for online lyric lines with no supplied translation when Show translations is enabled.
- Edit hidden settings in Manage Hidden Settings while keeping them hidden from their usual tabs.
- Move Copy Clean URL and Embed into Copy/Share and give both actions distinct icons.
- Use alternate artwork or a cover placeholder when the Up Next image fails to load.

## v1.1.0-c769dad

- Give the settings hide buttons a circular outline that matches the other controls.

## v1.1.0-22dbc76

- Restore Effects and Advanced as separate tabs. Keep account and Creator tools under Tools.
- Preload the Tools account profile and refresh it in place. Put the admin Add ISRC links button beside Profile.
- Keep hidden builds in Build Channels for switching or removal. Default the pinned lyric footer to No Writers.
- Show supplied translations in Space Gravity and Reviewer mode and preserve them when estimating word timing.

## v1.1.0-45bbd4f

- Organize Settings into Appearance, Lyrics, Views, Spotify Tweaks, Sources, and Tools. Group related controls and show short switches side by side when space allows.
- Open playlist folder choices on demand. Search results show their tab and section, and the build version in the footer opens Build Channels.

## v1.1.0-b97f678

- Reset per-song source choices with Clear Cache and check for fresh lyrics.
- Return to source lyrics after a successful Creator upload. Refresh approved lyrics immediately and show draft preview again when you make a new edit.

## v1.1.0-8e3aa2f

- Show Already showing source when a TTML Creator draft already matches its lyric source.

## v1.1.0-86623eb

- Attach commas and other trailing punctuation to the previous word when loading TTML into Creator, preserving the word timing.

## v1.1.0-5e42cfc

- Fill missing songwriter credits from Apple Music when enabled, while keeping the selected lyrics and timing.

## v1.1.0-a7b5edc

- Keep standalone parenthesized lrc.red lyrics in their original order and preserve word spacing in timed backing vocals.

## v1.1.0-c4b73ed

- Open Build Channels in a compact popup over Settings.
- Enable lrc.red by default and prefer its word sync over line-synced Apple Music lyrics.

## v1.1.0-c723f87

- Refresh lyrics as soon as you choose a source, including when a Creator draft was showing.
- Spin the refresh icon while lyrics are loading in place of the refresh popup.
- Credit Apple Music for retained timing and list community contributors first.

## v1.1.0-a5d8062

- Show text labels beside TTML Creator toolbar icons when the editor is wide enough.

## v1.1.0-ec2890c

- Use the selected lyrics font for the instrumental message.

## v1.1.0-78f01b5

- Show a small instrumental message at the bottom of the lyrics page, below the controls.
- Remove the Unmark instrumental button. Approved lyric uploads clear instrumental marks.

## v1.1.0-f90ac04

- Choose a lyric source for the current song from the lyrics toolbar.

## v1.1.0-df13d0d

- Keep the latest lead line centered so backing vocals can animate without pulling the lyrics out of place.

## v1.1.0-8f50186

- Show changes from every skipped Canary build, grouped by version, before and after updating.

## v1.1.0-6417e53

- Move the first-run preview out of Settings. Open it from Spotify DevTools with `LyssnaLyrics.showFirstRun()`.

## v1.1.0-c1247be

- Preview the first-run Spotify Tweaks and Welcome prompts under Advanced settings without changing preferences.
- Start sections with the previous singers, edit section headings, and pick common section names.
- Edit romanized readings in place or split them from the word menu. Show draft and backing-vocal actions in the combined Creator view.

## v1.1.0-d9dce5a

- Choose Spotify Tweaks before Welcome. Existing users can keep or disable their tweaks. Enhance Spotify Performance stays on either way.
- Offer a one-time cleanup for older saved spectrograms. Audio recordings and lyrics stay saved.
- Review Genius changes, edit song sections, clear Creator drafts, and time individual pieces of romanized readings.
- Choose a lyric source per song, use Spotify lyrics directly, and retry temporarily unavailable Apple Music lyrics.
- Request lyrics, flag instrumentals, and include alternate ISRCs and local artwork in submissions.
- Bring desktop lyric motion, early backing-vocal timing, and animated cover colors to the lyrics view.

## v1.1.0-ca9f2e1

- Keep measured spectrogram detail in place during repeated Spotify captures.
- Add Skip to missing to the Saved audio menu for partial recordings.
- Save audio before background compression to avoid gaps from slow encoding. Minimize video capture and disable its output after verifying Spotify.
- Smooth the placeholder music note and use a fresh cover palette in the lyrics background.

## v1.1.0-8ea975d

- Center the spectrogram gain slider at 0.5×, with finer steps and lower gain options.

## v1.1.0-652ec91

- Show a random Spotify Canvas frame when lyrics open paused. Use album art for the lyrics background while Canvas loads.

## v1.1.0-d2cb71a

- Sharpen live spectrograms with the same frequency analysis as imported audio and twice the time samples.
- Preserve more detail when recording at low Spotify volume by applying gain before 24-bit conversion.

## v1.1.0-4efa155

- Scroll to the newest active lyric when vocal lines overlap.

## v1.1.0-4f8aad2

- Keep matched local row numbers clear and reveal a single playback control on hover or keyboard focus.
- Show the green title and speaker in Your Library during matched local playlist playback.

## v1.1.0-df43dc2

- Rebuild local playlist playback around explicitly selected matches, preserving row numbers, the active playlist indicator, and continuation through the displayed order.
- Require a unique recording match for local playlist playback and Load TTML suggestions.

## v1.1.0-5dcbcd9

- Keep playlist numbers visible until hover or keyboard focus. Show the active playlist and highlight its current row during local playback.
- Continue in the playlist's displayed sort order when starting a matched local track.

## v1.1.0-2ba39ca

- Find more Apple Music syncs by checking alternate ISRCs and matching the recording length. Search Apple by title and artist when ISRCs miss.
- Let admins find upload accounts by name or ID, with reserved accounts listed first.

## v1.1.0-46d7c64

- Play the selected local match when opening an unavailable playlist track. Keep row numbers visible until hover or keyboard focus.

## v1.1.0-3fd9b63

- Show unavailable playlist tracks with a verified local replacement at normal brightness.
- Keep the source playlist active in the Spotify sidebar when a local replacement plays.

## v1.1.0-7d60b2b

- Keep the next word visible and clearly outlined when advancing with G or H in TTML Creator.

## v1.1.0-c14783b

- Play ISRC-matched local files in place of unavailable Spotify playlist tracks.

## v1.1.0-5e689b7

- Recover missing local artwork from the Spotify playbar when it shows the same track.
- Show a generic cover in lyrics and TTML Creator previews when artwork is unavailable.

## v1.1.0-4811c8d

- Match local files using Spotify album links and look up tracks directly when they’re missing from search.

## v1.1.0-f76afdf

- Move local recording matching below Submit to Lyssna. Confirm a suggested recording or enter a known ISRC.
- Match the TTML Reviewer dropdown to the main settings and give its row an outline.

## v1.1.0-2c9b25c

- Recover Apple Music lyrics when one Lyssna lookup returns a cached miss. Refresh lyrics also bypasses cached misses.

## v1.1.0-b303856

- Try MusicBrainz when catalogue searches miss an ISRC for a local file.
- Match untagged local files in Load TTML using a verified ISRC or Spotify track link.

## v1.1.0-ec38f4e

- Enable lyrics lookup and uploads by ISRC for matched local files, with a Lyssna search fallback.

## v1.1.0-0a47ee9

- Restore animated backgrounds and accent colours for embedded covers served as localfileimage URLs.

## v1.1.0-926230f

- Match Spotify Local Files by title, artist, and duration to look up lyrics by ISRC.
- Use embedded local cover art for lyrics backgrounds and colours.

## v1.1.0-340cba1

- Reset TTML Creator drafts to the best available lyric source. Undo restores the previous draft.
- Show the visualizer in artwork-only views and use saved spectrograms when Spotify omits pitch data.

## v1.1.0-b365ce2

- Freeze the TTML Creator playhead on pause and suspend Spotify playback transitions during editing.
- Remove word highlight fades and spectrogram scroll easing.
- Sharpen spectrogram zoom and improve transient detail.

## v1.1.0-711a77b

- Let admins find registered or reserved upload accounts by username or user ID.

## v1.1.0-9989e9b

- Open Copy actions, including Copy ISRC, when Spotify skips the menu for an unavailable track.
- Restore undo and redo shortcuts in TTML Creator.

## v1.1.0-9dfcf39

- Show Spotify Local Files in Lyssna Lyrics. Search supported sources or import TTML and LRC files, and save Creator drafts per local track.

## v1.1.0-8f8f2ed

- When Apple Music is credited, show contributor names based on their share of the timing.

## v1.1.0-d2473f9

- Count word and timing shares toward the 30% threshold for showing contributor names.

## v1.1.0-74701cb

- Show the second contributor’s name when their share is at least 30%, including on syncs with Apple Music credit.
- Control Creator’s reduced redraw mode with Enhance Spotify Performance.

## v1.1.0-f503e9a

- Reduce stutter when using lyrics popouts alongside TTML Creator by cutting editor and lyrics redraws during playback.

## v1.1.0-6023392

- Record spectrograms with twice the frequency and time detail. Existing captures still open and export.

## v1.1.0-fa2d86a

- Align Cinema Lyrics playback controls with the cover and keep lyrics and credits clear of the draft banner.

## v1.1.0-c35a802

- Open Cinema Lyrics or the lyrics popout while keeping TTML Creator open. Both windows show live draft edits and follow Creator playback.
- Customize spectrogram colors with new palettes, a gradient preview, and editable color stops. Exported spectrograms use the selected palette.
- Highlight active words in the editor with steady green instead of a white flash.

## v1.1.0-1944c8a

- Use Lyssna’s romanization engine in Spotify lyrics and TTML Creator. Read Japanese in context and keep word timing when showing readings.

## v1.1.0-7baebb7

- Hide the loading spinner in the profile menu when Your Updates is hidden.

## v1.1.0-7394a94

- Fade the active lyric line’s glow in and out on hover.

## v1.1.0-38abe2f

- Hide Your Updates and its divider on the new profile menu. Apply profile menu cleanup before either menu layout becomes visible.

## v1.1.0-690e080

- Restore submenu arrows and remove horizontal scrolling from the playlist popout.

## v1.1.0-ba90cec

- Restore profile menu cleanup, Copy and Share actions, and playlist covers and folder selection on Spotify’s updated menus. Older Spotify menus remain supported.
- Keep Spotify’s playlist search accessible when using selected folders.

## v1.0.1-5724bc2

- Increase overlap between contributor avatars.

## v1.0.1-a34a54f

- Stack contributor avatars closer together. Click the Apple Music credit or avatar to open the song’s Lyssna page.

## v1.0.1-243b01f

- Show Apple Music’s avatar first on Apple-based syncs. Editors under 30% stay in the avatar stack with their names hidden from the contributor line.

## v1.0.1-430e177

- Match Creator edits to an original Apple Music revision only when the original has word timing.

## v1.0.1-0e2fc85

- Enable Apple Music edit uploads through the live Lyssna submission API.

## v1.0.1-8b82b40

- Wrap long song titles in the Saved audio popover and keep the controls inside its width.

## v1.0.1-777aaf8

- Keep the original Apple Music sync in Lyssna song history when an edit from Creator is the first submission.

## v1.0.1-0768c1e

- Prefer word-synced Apple Music lyrics through Lyssna. Use Spicy Lyrics community syncs when they have word timing and Apple Music has line timing or less.

## v1.0.1-9235500

- Restore the sidebar layout and styling when opening the review queue from the Spotify top bar.

## v1.0.1-2747798

- Keep the lyrics toolbar on one row, with horizontal scrolling when space runs out.

## v1.0.1-dacfcf4

- Prefer Lyssna for Apple Music syncs. Use Spicy Lyrics for Apple Music only when the Lyssna lookup is unavailable.

## v1.0.1-4fb5f28

- Shorten the source name to Apple Music in Manage Sources.
- Remove the separate Apple Music priority toggle. The source list controls lookup order.

## v1.0.1-01eb257

- Show “Lyrics provided by: Apple Music (via Lyssna)” for Apple Music lyrics supplied by Lyssna.

## v1.0.1-d0016ea

- Keep fullscreen playback buttons at full brightness when the pointer is over the gaps between them.
- Respect the fullscreen visibility setting on instrumental tracks and tracks without lyrics.

## v1.0.1-8597efa

- Center album artwork for instrumental tracks in the regular and fullscreen lyrics views.

## v1.0.1-8ed7ccd

- Match the Lyssna app when a song has no lyrics. Search again, import a lyric file, or open TTML Creator from the screen.
- Center and resize the cover in fullscreen when a song has no lyrics. Restore the fullscreen transport, heart, and glass volume styling.

## v1.0.1-0a9e5f7

- Fetch Apple Music lyrics through Lyssna and label Apple Music lyrics with the service that supplied them.
- Let TTML Creator start from Apple Music lyrics supplied by Lyssna.
- Let reviewers mark recordings instrumental by ISRC from the missing-lyrics screen.

## v1.0.1-0f13892

- Fix Delete for selected words and lines when Spotify only delivers the key release.

## v1.0.1-d0b7c50

- Delete removes the selected word or the full line when the row is selected.

## v1.0.1-5f7d6c1

- Give selected TTML rows keyboard focus so Delete removes the whole line. Delete also removes the active line when a timing word is focused.

## v1.0.1-4f4b748

- Click a line in TTML Creator and press Delete to remove the whole line.

## v1.0.1-bd1535c

- Stop manual scrolling at the songwriter credits when the rest of the footer is pinned.
- Use the first About gallery photo in Now Playing and move the artist name, listeners, and Follow button over it.

## v1.0.1-977c012

- Keep pinned credits with the lyrics column when swapping artwork sides in Space Gravity.

## v1.0.1-5778e5c

- Apply Liquid Glass to the lyrics controls pill and its expanded quick settings.

## v1.0.1-fce80fe

- Match the first-upload notice to Load TTML, including Liquid Glass.
- Keep the lyrics toolbar in place when swapping artwork and lyrics.

## v1.0.1-afc796f

- Show the Lyssna terms before your first lyrics upload from TTML Creator or Load TTML. The notice explains why published syncs stay available for community edits.

## v1.0.1-ffbbe4e

- Animate the artwork and lyric columns when swapping sides.
- Keep the Lyssna song page open while Spotify changes tracks.
- Match the Lyssna desktop app’s fullscreen and cinema playback controls.
- Remove the theme selector from Appearance and match Animator Behavior sliders to Settings.

## v1.0.1-d21a8de

- Fetch community, Apple Music, and Spotify syncs directly through the official Spicy Lyrics API. Lyrics still show the provider and linked community credits.

## v1.0.1-2d1fc34

- Show one recording meter in the editor and bring the same recording, export, and storage actions to the Spotify playbar.
- Protect saved audio and spectrograms from later captures once a song is fully recorded.

## v1.0.1-f4e337c

- Songs without lyrics now offer TTML Creator and the Lyssna Discord. Fullscreen and Cinema center the album cover.
- The Review button opens the queue on the current page. Select a submission to open Creator.
- Hide Spotify’s extra hover fill while dragging the optimized volume slider.

## v1.0.1-91bcf0b

- Added Enhance Spotify Performance in Spotify Tweaks. It smooths volume drags and groups playbar and sidebar updates. Enabled by default.
- Reduced redundant Highlighter redraws during lyric animation.
- Added Bouncy Lyrics to Animator Presets.

## v1.0.1-d3e3ce2

- The Highlighter stays connected as words bounce in the regular lyrics view.

## v1.0.1-d7cb49e

- Space Gravity trails keep up to 10 words or 2.28 seconds of ink, whichever limit comes first. The tail retracts as the next word joins.

## v1.0.1-bccde58

- Space Gravity trails keep about 2.3 seconds of ink before the tail catches up.

## v1.0.1-6b980ad

- Space Gravity trails retract from the tail sooner. Crossing strokes darken where they overlap.
- Lyrics loading bars stay translucent with the visualizer on.

## v1.0.1-e7c0923

- The continuous Space Gravity trail glides into the next word while staying connected.
- The song-timed Highlighter layer is stronger on connected words.

## v1.0.1-e23400c

- Space Gravity draws an unbroken Highlighter trail beneath each connected group of words. The word highlight follows the song above it.
- Pinned settings expand beside their own icons. Click the same icon to close its picker, or click another to switch.

## v1.0.1-b94bcad

- Space Gravity's Highlighter trails tuck under the ink at both words and follow the painted edge during early handoffs.

## v1.0.1-6a27576

- The Hide artwork icon's divider slides with its chevron on hover and keyboard focus.

## v1.0.1-33ebb72

- Pinned pickers extend along the toolbar, sideways for a horizontal pill and vertically for a compact pill.
- Toolbar icons move once on hover or keyboard focus, then return to rest when it ends.

## v1.0.1-791afd4

- Pin Lyrics font from Appearance. Choose a font or switch back to Default while keeping your custom choice. The app font has its own switch.
- Pinned pickers expand the lyrics toolbar with the other controls still visible. All pinned icons animate on hover and keyboard focus when Reduce Motion is off.

## v1.0.1-ebeea20

- Pin Animator Presets and Unique word filters from Effects. Choose a preset or filter directly in the lyrics toolbar.

## v1.0.1-acda0c4

- Animator Behavior docks inside the lyrics area, clear of Spotify's sidebar. Preset controls stack when the panel is narrow.

## v1.0.1-9da80b9

- Adjust Word density in Effects when Space Gravity is on. 100% keeps the previous density.

## v1.0.1-4831237

- Standalone backing vocals in Space Gravity get their own Highlighter trails. Each trail ends with its phrase.
- The visualizer uses fewer layout reads, and Space Gravity does less work per frame when words drift and trails follow them.

## v1.0.1-704bb1f

- Space Gravity's marker trails ripple as words move. Both ends stay lined up with the ink.
- Early Highlighter handoffs use two layers. The base trail moves ahead while a brighter pass follows the word's original timing.
- Pin Visualiser to the lyrics toolbar from settings.

## v1.0.1-f350516

- Visualizer bars launch individual Space Gravity words on contact. Rising bars hit harder, and off-center hits send the word up at an angle.
- Highlighter's opening mark and painted tails stay attached to moving words. Connecting strokes follow both words as they drift and spin.
- The marker starts longer trips earlier and eases into the next word.

## v1.0.1-dffb46b

- Visualizer uses 48 bars at half the previous height. Space Gravity lyrics bounce with the beat.
- Highlighter hands off sooner between closely spaced words. The live stroke follows word motion, including custom animator springs.
- Manage Stored Data uses saved byte counts and lists recordings, spectrograms, and animated covers for individual deletion. With exports enabled, download audio, spectrogram PNGs, or cover videos.
- Canary update notices show the matching build notes from the Lyssna Lyrics website.

## v1.0.0

### A fresh start, I wonder what adventures await us?

- **Word-synced lyrics** in Spotify’s main view, Now Playing sidebar, fullscreen, Cinema and pop-out. Follow duets, backing vocals, translations and romanization when available.
- **Personalize the lyrics view** with Canvas, animated album art, Space Gravity, Highlighter, custom fonts and pinned credits.
- **TTML Creator** lets you time words and syllables against a waveform or spectrogram, preview drafts and save them for a song. On supported clients, share Spotify audio to capture a spectrogram and play back recorded sections at a different speed.
- **Lyssna community lyrics** are available as a source. Connect your Lyssna account to submit a sync from Creator, share an existing TTML file with an Uploader account, or import lyrics locally for one song or in bulk.
- **Spotify enhancements** add a refined share menu, track metadata copying, a compact device picker and playlist menu options.
