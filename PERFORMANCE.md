# Performance branch measurements

Use `npm run build` to compare the final module including license notices. Vite's gzip figure covers the plugin payload only. Wall-clock figures below are local Node 26.12.1 microbenchmarks. Spotify frame rate, memory use and startup latency still need measurement inside the host.

| Revision | Change | Module bytes | Vite gzip kB |
| --- | --- | ---: | ---: |
| 3aa73f57 | Master baseline | 3,882,728 | 1,611.86 |
| c0d386c5 | Playback indexing, frame scheduling, packed assets and editor work | 3,030,648 | 1,553.86 |
| 8e1f8f0b | Stored ZIP writer | 2,964,799 | 1,505.37 |
| e96fcb13 | Shared syllable rules only | 2,958,833 | 1,504.50 |
| ff1db942 | Packed Lucide shapes | 2,930,688 | 1,501.69 |
| 15adce3f | Offline reading table | 2,908,501 | 1,484.43 |
| 9f82c81f | Direct WebGL upload for scaled covers | 2,908,432 | 1,484.41 |
| ee898d9f | Fragmented AVC reader | 2,835,425 | 1,442.08 |

## Dependency experiments

- **ZIP.** Python zipfile read both a 2-entry archive and a 65,536-entry ZIP64 archive. CRC checks, a Unicode path and binary readback passed. Large file offsets beyond 4 GiB still need coverage.
- **Syllables.** The shared rule subset from compromise-speech 0.2.0 matched the previous single-term adapter on 57,568 dictionary, case and apostrophe inputs. The full document parser and plugin packages are gone.
- **Icons.** All 151 used icons matched Lucide across five SVG prop sets. Building 20,000 SVG element trees in production React took a median 4.43 ms versus 35.79 ms over nine runs. The first packed version increased gzip by 0.94 kB. Replacing generated keys with stable local indices brought gzip below baseline.
- **Offline readings.** The compact reader matched transliteration 2.7.0 on every BMP code unit alone and in mixed Han text, plus 20,000 seeded strings. The first pass mishandled Roman numerals. Preserving both numeric and Latin classifications fixed the mismatch. Median time for 20,000 mixed strings fell from 45.77 ms to 20.98 ms over seven runs.
- **Wrapped.** Six synthetic FFmpeg clips covered DASH, CMAF, interleaving, signed composition offsets and B-frames. Applying edit lists fixed a 66.7 ms offset. All 600 packet payloads, key flags, durations and timestamps matched Mediabunny. OpenH264 pixel hashes and frame timing matched on decode and replay. Reading 3,000 packets took 1.54 ms versus 8.14 ms median over nine runs. Native playback remains first choice. The fallback reads clear fragmented AVC segments from the manifest.
- **Fonts.** Recompressing WOFF2 data offered little benefit on the largest fonts. Kept existing coverage, variable axes and original files.

## Follow-up measurements

Profile long sessions, seek-heavy playback, large TTML drafts and low-end GPU rendering in Spotify. Check local cover orientation and color across video transitions. Include offline startup and a clean dependency install in release validation.
