# Runtime subsets

The directory names pin the upstream packages. Keep each license alongside the data or code. The main build collects notices in [scripts/build.mjs](../scripts/build.mjs). Preserve the corresponding upstream notices when replacing a subset. The [measurements](../docs/agent-outputs/PERFORMANCE.md) describe the output comparisons.

## Data updates

- **Lucide React 1.76.0.** The Vite and TypeScript aliases point synced imports to [icons.ts](../src/icons.ts). For a new icon, use the matching upstream icon module's `__iconData`. Store its canonical name in `icons.json` with the node array first and any aliases after it. Copy each SVG tag and attributes, omitting the generated React key. Export the component from `icons.ts` with `packedIcon` using the canonical name. Multiple exports can share a shape.
- **country-flag-icons 1.6.20.** The countdown reads the 3x2 SVG element trees in [world-midnights.ts](../src/world-midnights.ts). Include any new country code used by the schedule. Check the separate events build.
- **emojibase-data 18.0.0.** The shortcode table contains one space-separated name and glyph per line. Keep local aliases first and English iamcal aliases in their original priority order. [compress-text.mjs](../scripts/compress-text.mjs) groups them at build time.
- **transliteration 2.7.0.** Each row contains 16 readings in code point order. The key is the four-digit uppercase hex value of the first character. [reading-table.mjs](../scripts/reading-table.mjs) packs the Han table and script pages. Hangul uses arithmetic in the reader.

## Code updates

- **compromise-speech 0.2.0.** Keep the single-term exception, vowel and boundary rules together. The editor calls them through [ttml-syllables.ts](../src/creator/ttml-syllables.ts).
- **nspell 2.1.5.** [spelling-dictionary.ts](../src/creator/spelling-dictionary.ts) expands the exact English files pinned in [review-field.tsx](../src/creator/review-field.tsx). Check the affix directives, flag format and ordinal patterns before changing those digests. [spelling.ts](../src/creator/spelling.ts) preserves suggestion ordering. [spelling-letters.ts](../src/creator/spelling-letters.ts) filters edits using the expanded dictionary.
- **@kawarp/core 1.4.0.** [Ambience](../src/lyssna/ambience.tsx) owns the canvas and animation clock. The local renderer keeps eight blur passes, no tint, a 500 ms transition and the original WebGL fallback. The fixed blur allows immediate release of full-size source textures. Keep the interface in `index.d.ts` aligned with the renderer. Compare first cover, crossfades, video smoothing, paused seeks, resize and disposal when changing it.
- **dictionary-en and openh264-kmp.** Only notices are stored here. The application loads the pinned runtime files on demand.
