# Keep Now Playing steady through reversals

At `f07786c6`, Lyssna already animates the main slot and sidebar together while Spotify controls the grid ([slide, lines 44-103](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/sidebar-slide.ts#L44-L103)). Keep that geometry. The remaining risks arise when a second click reaches Spotify, a snapshot replaces the panel, or a song change moves the lyrics card. This review covers source at that revision. The earlier [frame measurements](../PERFORMANCE.md#now-playing-width-changes-and-input-handling) do not establish how often these paths produce visible jumps in Spotify.

See [the local changes and build results](../PERFORMANCE.md#spotify-canvas-preloading-and-now-playing) for the follow-up.

## Two controls can reverse one close

During a deferred close, clicking the same button reverses the slide and consumes the click. Closing with the header X and then using the playbar toggle takes a different branch. Lyssna can reverse while Spotify also receives a toggle ([click handler, lines 139-178](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/sidebar-motion.ts#L139-L178), [Peek proxy, lines 172-203](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/enhancements/features/disablePeek.ts#L172-L203)). Match the intended panel across controls. Consume a trusted Now Playing reversal only while its native close is unsent. Let Queue, Friends and Review switches proceed.

## Hidden Peek can leave one gap

Several selectors hide the panel, but only one marker restores the main area's width. That marker depends on inner content being mounted ([Peek styles, lines 433-448](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/enhancements/styles.css#L433-L448), [visibility, lines 320-351](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/enhancements/features/disablePeek.ts#L320-L351)). Use matching visibility conditions for both changes. Preserve the measured closed edge and skip the extra gap when Review occupies the slot or Spotify already spans it. Compare displacement thresholds in layout pixels so CSS zoom cannot change which slides qualify ([closing, lines 118-136](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/sidebar-motion.ts#L118-L136), [opening, lines 209-233](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/sidebar-motion.ts#L209-L233)).

## Snapshots can change the artwork crop

Unrelated Close buttons can trigger a panel copy ([selectors, lines 10-24](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/sidebar-motion.ts#L10-L24)). Restrict generic close controls to the panel, retain explicit external toggles and Escape, and discard copies when ownership changes. The copy stretches video to its box and centers images ([capture, lines 15-71](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/sidebar-snapshot.ts#L15-L71)). Preserve object fit, position and clipping. Skip transparent branches before copying media.

## Song changes can move the expanded card

Track changes unmount the component that owns expansion. Cleanup moves the preview back into Spotify's list ([card, lines 34-63](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/now-playing-card.tsx#L34-L63), [placement, lines 893-910](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/plugin.tsx#L893-L910)). Keep the expanded shell through loading. Reset track-specific lyrics immediately and respect hide-empty preferences once lookup settles.

The animated cover changes portal targets with sidebar visibility. Unmounting its decoder clears the video source ([portal, lines 112-145](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/now-playing-card.tsx#L112-L145), [cleanup, lines 391-429](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/motion-artwork.tsx#L391-L429)).

## What to inspect during playback

Watch the first copied frame and the final native frame separately. A stationary gutter can coexist with a crop change or decoder restart. Where surfaces share artwork, preserve one decoder and attach a sidebar mirror while keeping ambience connected ([shared clock, lines 46-119](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/motion-frames.ts#L46-L119), [ambience, lines 106-124](https://github.com/LyssnaHQ/lyssna-lyrics/blob/f07786c6c6e753727b53a58f252f2d2227469708/src/now-playing.ts#L106-L124)).
