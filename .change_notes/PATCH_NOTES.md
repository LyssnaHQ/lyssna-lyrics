# Lyssna Lyrics patch notes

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

## v1.4.0

### Lyssna Lyrics 1.4.0 is out 🎉

Already installed? Look for the update notice inside Spotify. New to Lyssna Lyrics? [Install the plugin](https://github.com/LyssnaHQ/lyssna-lyrics#install).

### ✨ Highlights

- **Spotify Wrapped on desktop.** Open **Wrapped** beside Search when your recap is available.
- **Sign in to Lyssna from Spotify.** Open **Sign in** in Settings and approve the connection on Lyssna. The approval page supports signing in with Discord in the app or your browser.
- **One review conversation.** Read comments and review notes together, in order, with profile pictures and timestamps.

### 🎁 Spotify Wrapped

- Hear the recap soundtrack at your Spotify volume. Synced lyrics appear in Wrapped or move to **Now Playing** when its sidebar is open.
- Tear open your **Artist Cards** pack, flip cards to see listening stats, and swipe through your artists and albums.
- Drag around your **Listening Place**. Bring a featured song into the center to play it. The scene plays video and ambient audio when Spotify supplies them.
- Watch and replay artist greetings. Your song picks up where it paused when the greeting ends.
- Guess your listening age and jump between years in **Time Machine** to hear each year’s featured song.
- Save your Wrapped playlist and the song from your **Audio Twin**. Both controls show when the item is already in your library.
- Download story and recap cards as PNGs. If you open a playlist or browse away, choose **Resume Wrapped** to return to the same story.

### 🎤 Lyrics and playback

- Lyrics credits can show a reviewer’s avatar alongside the contributors.
- **Your Top Songs** and **Your All-Time Top Songs** show your personal listen counts when Spotify supplies them.
- **Ask DJ** closes as soon as you send a request. If the request starts DJ, it goes through after the opening narration.

### ✍️ TTML Creator

- Creator honors **Prefer Apple Word Sync** when opening or resetting a draft.
- Genius matching checks co-credited artists, and **Open Genius in browser** opens the matched song page.
- **Load audio** matches the editor’s other buttons. Playbar controls show Spotify-style hover labels, and the spectrogram toggle sits at the far left of the controls.

### 🔍 Reviewing

- Select and copy conversation text. Links to sites allowed by Lyssna open in your browser.
- **Review** and **Sync feedback** reopen the selected submission after a Spotify refresh or restart. **What’s New** remembers which tab you were on.
- Threads with **Changes requested** move up in History when new activity appears. Approved submissions stay sorted by approval time.

### ⚙️ Settings

- Drag Spotify by its top edge while Lyssna Settings is open.
- Messages such as **Log exported** stay above the Settings footer until you dismiss them or leave the page.

### 🛠️ Fixes

- Switch playback back to **This computer** from the classic device picker.
- The uncurated lyric notice clears on refresh when the same revision is approved.
- Open update notices and their details refresh when a newer build becomes available.

## v1.3.1

- **Resend revised lyrics from Creator.** After a reviewer requests changes, **Submit to Lyssna** updates your existing submission and sends it back for review.
- **Review replies and revised syncs in Spotify.** Open **To review** in Sync feedback to see submitter replies, new revisions, and previous reviewer notes. Opening a pending submission claims the review lock when available. Notifications clear after a decision.
- Feedback rows use cover art from the submitted Spotify link when available. Notification rows omit the “Unread” label.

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

## v1.1.0

### ✨ Highlights

- **Apple Music lyrics through Lyssna.** Apple Music word sync takes priority. Spicy Lyrics community syncs are used when they have word timing and Apple Music has line timing or less. TTML Creator can start from Lyssna’s Apple Music lyrics, and the lyrics footer credits Apple Music (via Lyssna).
- **Space Gravity reacts to the visualizer.** Bars send individual words flying on contact. A new Word density slider lets you decide how many words float around the current line.
- **Highlighter follows the words.** The ink stays connected as lyrics bounce in the regular view or drift in Space Gravity. The trail can glide toward the next word while a brighter stroke stays in time with the song.
- **Fullscreen and Cinema get the Lyssna desktop controls.** Use the glass seek and volume sliders, save the song from its artwork, and choose whether time or playback controls stay visible. Instrumental tracks show centered album artwork in the regular and fullscreen views.
- **TTML Creator gains song sections and singer labels.** Use labels like `[Chorus]` in the text editor, or fetch matching sections from Genius while keeping your existing words and timing.
- **Review submissions inside Spotify.** Reviewers can open the Priority and Backlog queues from the top bar, then select a submission to compare changes, play the draft, comment, or make a decision in Creator.

### 🎨 Lyrics and appearance

- Added the **Bouncy Lyrics** animator preset. Animator Behavior now opens beside the lyrics so you can see your tuning in action, with sliders that match the rest of Settings.
- Pin the visualizer, animator presets, word filters, or lyrics font to the lyrics toolbar. Pickers expand from their own buttons, and the font picker remembers your custom font when you switch back to Default.
- The toolbar stays on one row and scrolls sideways when space runs out. It follows Liquid Glass, plays its icon animations once per hover or keyboard focus, and holds its position when you swap artwork sides.
- Swapping artwork sides animates the cover and lyrics into place. Pinned Space Gravity credits move with the lyrics, and manual scrolling stops at the songwriter credits when the rest of the footer is pinned.
- The visualizer uses 48 shorter bars. Space Gravity trails follow the ink as words move, retract from the tail, and darken where strokes cross. Standalone backing vocals get a trail for their own phrase.
- Hovering between fullscreen buttons keeps them at full brightness. Tracks without lyrics follow the same fullscreen visibility setting as other tracks.
- Songs without lyrics show shortcuts to TTML Creator, Discord, retry, and lyric file import. Fullscreen and Cinema center the album artwork for those songs.
- Lyrics and app fonts have separate switches. Appearance drops the light, dark, and system theme selector.

### 🛠️ Creator, community, and storage

- Open a Lyssna song page by clicking its contributor credits. Browse profiles and edit history inside Spotify, use Back to return to a previous page, and keep the sheet open when the track changes.
- The first upload from Creator or Load TTML shows the Lyssna terms and explains why published syncs stay available for community edits.
- When a song’s first submission is an edit of word-synced Apple Music lyrics from Creator, Lyssna keeps the original sync alongside the edit. The song page credits Apple Music on the original.
- Reviewers can mark a recording as instrumental from the missing-lyrics screen.
- Press Delete on a selected word or select the line number to delete the full line. Undo restores the edit.
- The Creator transport sits clear of the editor content and spectrogram. The playback speed slider follows the Lyssna desktop styling.
- The recording meter and its actions are available in Creator and the Spotify playbar. Fully recorded songs keep their saved audio and spectrogram when you play them again.
- **Manage Stored Data** shows storage use faster and lets you remove individual recordings, spectrograms, and animated covers. When exports are enabled, you can also save individual audio files, spectrogram PNGs, and cover videos.
- Spicy Lyrics community syncs now come directly from the official API, so Lyssna no longer starts the Spicy Lyrics extension in the background. Apple Music via Spicy Lyrics is reserved for when Lyssna’s Apple Music lookup is unavailable.

### Spotify tweaks and updates

- **Enhance Spotify Performance** is on by default. Volume stays responsive while dragging, and playbar and sidebar updates are grouped to reduce extra redraws.
- **Spotify Tweaks** replaces Enhancements. Hide Home Config works with Spotify’s current profile menu, and the classic device picker shows icons for more device types.
- The Now Playing artist card uses the first photo from the artist’s About gallery when available, with the artist name, listener count, and Follow button over the image.
- F5 reloads Spotify on macOS when Spotify receives the key and you’re outside a text field.
- The Stable launcher loads from GitHub even when the test server is unavailable. Canary update prompts show the notes for the build you installed.
- Build Channels refreshes available builds each time you open Manage.

## v1.0.0

### A fresh start, I wonder what adventures await us?

- **Word-synced lyrics** in Spotify’s main view, Now Playing sidebar, fullscreen, Cinema and pop-out. Follow duets, backing vocals, translations and romanization when available.
- **Personalize the lyrics view** with Canvas, animated album art, Space Gravity, Highlighter, custom fonts and pinned credits.
- **TTML Creator** lets you time words and syllables against a waveform or spectrogram, preview drafts and save them for a song. On supported clients, share Spotify audio to capture a spectrogram and play back recorded sections at a different speed.
- **Lyssna community lyrics** are available as a source. Connect your Lyssna account to submit a sync from Creator, share an existing TTML file with an Uploader account, or import lyrics locally for one song or in bulk.
- **Spotify enhancements** add a refined share menu, track metadata copying, a compact device picker and playlist menu options.
