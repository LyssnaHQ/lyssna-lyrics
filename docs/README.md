<div align="center">

<img src="../assets/lyssna-lyrics-header.webp" alt="Lyssna Lyrics" width="100%" />

<p>
  <a href="#install"><img src="https://img.shields.io/badge/Install_Lyssna_Lyrics-1ED760?style=for-the-badge" alt="Install Lyssna Lyrics" /></a>
  <a href="https://lyssna.org/guides"><img src="https://img.shields.io/badge/Lyssna_Guides-303D34?style=for-the-badge" alt="Lyssna guides" /></a>
  <a href="https://discord.gg/qfYAsFQawp"><img src="https://img.shields.io/badge/Join_our_Discord-5865F2?style=for-the-badge&amp;logo=discord&amp;logoColor=white" alt="Join the Lyssna Discord" /></a>
</p>

**[Explore features](#features) · [Create and share lyrics](#create-and-share-lyrics) · [Releases](https://github.com/LyssnaHQ/lyssna-lyrics/releases) · [Lyssna for Windows](https://lyssna.org/)**

</div>

Lyssna Lyrics brings word-synced lyrics and a TTML editor to Spotify Desktop. Open it from the microphone in your playbar to follow a song, check your own sync, or share timed lyrics with the Lyssna community.

## Features

| | What you can do |
| :-- | :-- |
| **Synced lyrics** | Follow words or lines, read translations and romanization, and click a line to seek. Duet alignment and backing vocals follow the timing available for the track. |
| **Lyrics wherever you listen** | Use Spotify’s main view, Now Playing sidebar, fullscreen, or Cinema. Open a floating pop-out on clients that support it. |
| **Artwork and effects** | Choose animated, static, or artwork-based backgrounds. Show Spotify Canvas or an Apple Music animated cover when available. Try Space Gravity, Highlighter, or a custom animator preset. |
| **Personal layout** | Set lyric and interface fonts, timing offsets, and pinned credits. Enable Liquid Glass for settings and pin your favorite effects to the lyrics toolbar. |
| **Your lyric sources** | Play approved community lyrics from Lyssna, load your own timed files, and manage source priority in **Settings › Sources › Manage Sources**. |
| **Spotify enhancements** | Copy clean links, track IDs, song names, and ISRCs. Customize the share menu, device picker, playlist picker, and playbar buttons. |

## Install

### Spicetify

Open **Spicetify Marketplace › Extensions**, search for **Lyssna Lyrics**, and choose **Install**. [Spicetify Marketplace guide](https://spicetify.app/docs/customization/marketplace)

<details>
<summary>Install manually</summary>

1. Set up [Spicetify](https://spicetify.app/docs/getting-started) with Spotify Desktop.
2. Save [`lyssna-lyrics.mjs`](https://raw.githubusercontent.com/LyssnaHQ/lyssna-lyrics/master/loader/lyssna-lyrics.mjs) into Spicetify’s **Extensions** folder. Run `spicetify config-dir` to find it. If you installed an older launcher manually, replace it with this file.
3. Enable the loader and apply Spicetify. Spotify may restart.

   ```sh
   spicetify config extensions lyssna-lyrics.mjs
   spicetify apply
   ```

</details>

Click the **microphone** in the playbar to open lyrics. Use the **gear** in the lyrics toolbar or **Lyssna Lyrics settings** in Spotify’s profile menu. [Spicetify extension guide](https://spicetify.app/docs/customization/extensions)

### SpotiKit

Build the project, then copy [the packaged extension](#build-and-maintain) from `dist/spotikit` into SpotiKit’s **Extensions** folder. The lyrics button appears in the playbar or top bar, depending on the client.

<details>
<summary>Fullscreen, Cinema, and uninstall</summary>

- **Fullscreen** fills the display. Use the playbar or lyrics toolbar button, or press <kbd>F11</kbd> in the lyrics view. Hold <kbd>Shift</kbd> when opening fullscreen to use Cinema inside Spotify.
- **Cinema Lyrics Window** opens a separate resizable window. Run `spicetify enable-devtools`, enable **Cinema Lyrics Window** in **Settings › Layout**, then use its playbar button.
- **Uninstall from Spicetify** by running `spicetify config extensions lyssna-lyrics.mjs-` and `spicetify apply`. You can then remove the loader file from **Extensions**.

</details>

## Create and share lyrics

### Time a sync in Spotify

1. Enable **TTML Creator** in **Settings › Advanced**, then click the editor button beside fullscreen in the playbar.
2. Start from the current lyrics, import a file, or paste your own text. Time words and syllables against the waveform or spectrogram. The editor supports duet lines, backing vocals, translations, and romanization.
3. Use **Show preview** and return to the lyrics view to check the draft with the song. Use **Reviewer mode** in the preview bubble to check timing with default lyric rendering and your chosen artwork and layout.
4. Choose **Use for this song** to save the sync locally, or copy or export the TTML. Creator keeps autosaved drafts and earlier versions in **Saves**.

On supported clients, share Spotify audio to capture a spectrogram and replay recorded sections at a different speed. You can also open a local audio file for timing. See how much space saved audio, spectrograms, and animated covers use under **Advanced › Manage Stored Data**.

### Choose singer colors

Click a section heading in **TTML Creator** and select the color swatch beside a singer or group. Choose a preset, adjust the color, or enter a hex code. The pipette opens the system color picker. Use the reset arrow to restore automatic coloring. Choose **Save section** to apply the color throughout that song. Set **Sections and singers** to **On** or **Only colors** to see the colors during playback.

### Lyssna TTML extension for singer colors

Lyssna exports one optional `lyssna:voiceColor` element per customized voice under `tt/head/metadata`. This uses the [TTML2 extension mechanism for metadata](https://www.w3.org/TR/ttml2/#metadata-vocabulary-metadata). A player can ignore these elements without losing lyric text, timing, or duet assignments.

```xml
<metadata xmlns:lyssna="https://lyssna.org/ns/ttml">
  <lyssna:voiceColor name="Bao The Whale" color="#58c7ff"/>
  <lyssna:voiceColor name="Shylily &amp; Neuro-sama" color="#e397ff"/>
</metadata>
```

The `name` identifies a voice in `lyssna:singer`. Matching ignores case and the order of members in a group. A group has its own color, independent of each member's solo color. The `color` value is an opaque sRGB color in `#RRGGBB` form. Readers ignore missing names and invalid colors. If a name occurs more than once, the last valid entry wins. Unlisted voices use the player's automatic colors.

### Submit a song’s lyrics to Lyssna

1. Open **Settings › Advanced › Lyssna Account** and choose **Sign in**. Approve the connection in your browser, then paste the sign-in result into Spotify and choose **Connect**. Confirm your email on Lyssna before submitting.
2. Play the Spotify song that matches your sync. Choose **Submit to Lyssna** from Creator once the timing is complete. If you already have a `.ttml` or `.xml` file, Uploaders and higher roles can submit it through **Load TTML › Submit to Lyssna**.
3. Lyssna links the submission to the Spotify track and includes its ISRC when available. Submissions from Uploaders and higher roles go live automatically. Other submissions wait for review. Once approved, the sync and its contributor credits are available through the **Lyssna Lyrics** source.

[Lyssna account](https://lyssna.org/account) · [Lyssna guides](https://lyssna.org/guides)

### Load or review a file locally

Open **Load TTML** in the lyrics toolbar. Lyssna accepts TTML, XML, and LRC for local playback.

| Load option | Duration |
| :-- | :-- |
| **Temporary Load** | Current song, until lyrics reload. |
| **Session Load** | That song, until Lyssna restarts. |
| **Persistent Load** | Saved for the song across restarts. |

Use **Bulk Load** to match multiple files to songs and **TTML Database** to find, download, or remove saved files. **TTML Reviewer** is available from the same menu for checking temporary imports or applying review settings throughout the lyrics view.

## Updates and support

The loader follows the channel selected in **Settings › Advanced › Build Channel**. The launcher, Stable release metadata, and patch notes come from GitHub-backed URLs. Beta, Canary, and private builds use ipixelgalaxy.com. Stable loads from GitHub Releases even if the test server is unavailable.

If you received a private build key, paste it under **Hidden build key** and choose **Apply and reload**. **Remove key** returns to your public channel. Public builds show a notice when an update is available.

For help, include the build channel, version, Spotify client, and what you were doing. For lyric timing issues, include the track link and the affected line or timestamp. [Discord](https://discord.gg/qfYAsFQawp) · [GitHub issues](https://github.com/LyssnaHQ/lyssna-lyrics/issues)

Use **Advanced › Import and export settings** to transfer compatible preferences, animator presets, per-song offsets, and saved lyrics between Lyssna Lyrics and Lyssna for Windows.

## Build and maintain

Use the [code map](code-map.md) to find a feature or trace a bug. The [cleanup checklist](agent-outputs/cleanup.md) tracks unused code, duplication and refactoring opportunities. See the [2.0.0 performance highlights](agent-outputs/PERFORMANCE_HIGHLIGHTS.md) for measured changes.

<details>
<summary>Local build, publishing, and update previews</summary>

Install Node.js LTS and build the extension with npm.

```sh
npm ci
npm run build
```

When changing [seasonal effects](../src/seasonal-effects.tsx), their styles or their dependencies, run `npm run build:events` before `npm run build`. Commit the generated file in `assets/events` and [asset manifest](../src/seasonal-asset.json) together. Keep older files for installed versions. The [loader](../src/seasonal-loader.tsx) fetches the matching file from GitHub when an effect is active or an admin signs in.

The versioned bundle is in `dist/builds`. The build also produces the v1.0 entrypoint and the SpotiKit package.

- **Stable** uses a public [GitHub Release](https://github.com/LyssnaHQ/lyssna-lyrics/releases). Attach `lyssna-lyrics@<version>.mjs` to a matching `v<version>` release, then set `stableRelease.tag` and `stableRelease.digest` in [loader/channels.json](../loader/channels.json) from GitHub’s release metadata. The loader checks the asset against that SHA-256 digest.
- **Beta and Canary** use `Y:/website/lyssna-plugin/rewrite/v1.0/channels.json`. Run `npm run build -- --test` to upload the Canary bundle and update the hosted manifest. For Beta, place the bundle under `builds/` on the website and set `channels.beta` in that manifest. Set a channel to `null` to disable it.
- **Private builds** use `npm run build -- --hidden [version]`. The command publishes to `builds/hidden/<key>/` and prints its access key. Anyone with the key can load the build. Keep the directory unlisted and remove a build’s manifest and bundle to retire its key.

Add user-visible changes to [PATCH_NOTES.md](../.change_notes/PATCH_NOTES.md) under a heading like `## v0.1.0`. Use these Spotify DevTools commands to preview the dialogs.

```js
LyssnaLyrics.showStartup()
LyssnaLyrics.showFirstLoad()
LyssnaLyrics.showUpdateAvailable()
LyssnaLyrics.showUpdatedDialog()
```

### Desktop sync

Run `npm run sync:app` to preview changes from the neighboring `lyssna-app` checkout's HEAD. To target a specific revision, use `npm run sync:app -- ../lyssna-app <commit>`. The script writes to a temporary folder and leaves both checkouts untouched.

1. Review `plugin.patch` for plugin compatibility, then use the printed Git command to apply the clean merges.
2. Resolve files in `conflicts/` and copy the resolved files into `src/lyssna`. Review `manual.diff` for changes to shared types, styling and other partial ports. Keep [plugin-specific behavior](agent-outputs/cleanup.md#desktop-sync).
3. After integrating the changes and building successfully, copy the preview's `UPSTREAM` over the [renderer source revision](../src/lyssna/UPSTREAM).

</details>

## Credits and license

- **iPixelGalaxy** maintains Lyssna Lyrics. [GitHub](https://github.com/iPixelGalaxy)
- **Arashii** and the Lyssna contributors developed the desktop renderer and editor shared with the extension. [Lyssna](https://lyssna.org)
- **Fraktality** developed the spring model used in the lyric animator. [spr](https://github.com/Fraktality/spr)
- **Better Lyrics** provides Kawarp, which animates artwork backgrounds.
- **Lucide** provides the microphone and interface icons. Font and library licenses ship with the build. [Third-party notices](THIRD_PARTY_NOTICES.md)

Lyssna Lyrics is licensed under the **GNU Affero General Public License v3.0**. [License](../LICENSE)
