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
| 2d9e29ab | Batch English dictionary expansion | 2,833,108 | 1,441.63 |
| cedf90d2 | Keep fonts out of shadow roots | 2,833,165 | 1,441.66 |
| b6041ab0 | Group runtime CSS rules | 2,833,481 | 1,441.80 |
| 121c463c | Reuse decoder scratch space | 2,833,581 | 1,441.90 |
| ff810cb4 | Compress and serialize drafts | 2,833,753 | 1,442.02 |
| 9befe144 | Group related assets before compression | 2,827,693 | 1,434.76 |

## Dependency experiments

- **ZIP.** Python zipfile read both a 2-entry archive and a 65,536-entry ZIP64 archive. CRC checks, a Unicode path and binary readback passed. A simulated gap of 4 GiB plus 12,345 bytes also preserved the next entry and the central directory. Actual multi-gigabyte file I/O remains unmeasured.
- **Syllables.** The shared rule subset from compromise-speech 0.2.0 matched the previous single-term adapter on 57,568 dictionary, case and apostrophe inputs. The full document parser and plugin packages are gone.
- **Icons.** All 151 used icons matched Lucide across five SVG prop sets. Building 20,000 SVG element trees in production React took a median 4.43 ms versus 35.79 ms over nine runs. The first packed version increased gzip by 0.94 kB. Replacing generated keys with stable local indices brought gzip below baseline.
- **Offline readings.** The compact reader matched transliteration 2.7.0 on every BMP code unit alone and in mixed Han text, plus 20,000 seeded strings. The first pass mishandled Roman numerals. Preserving both numeric and Latin classifications fixed the mismatch. Median time for 20,000 mixed strings fell from 45.77 ms to 20.98 ms over seven runs.
- **Wrapped.** Six synthetic FFmpeg clips covered DASH, CMAF, interleaving, signed composition offsets and B-frames. Applying edit lists fixed a 66.7 ms offset. All 600 packet payloads, key flags, durations and timestamps matched Mediabunny. OpenH264 pixel hashes and frame timing matched on decode and replay. Reading 3,000 packets took 1.54 ms versus 8.14 ms median over nine runs. Native playback remains first choice. The fallback reads clear fragmented AVC segments from the manifest.
- **Fonts.** Recompressing WOFF2 data offered little benefit on the largest fonts. Kept existing coverage, variable axes and original files.
- **Optional assets.** The dictionary and OpenH264 packages were installed only for license text. Keeping those notices in vendor removed 958,676 bytes of installed files. The runtime still downloads the same pinned assets. The final module hash was identical before and after.
- **Countdown.** Replaced country-flag-icons with the 92 SVG trees used by the 118 time zones. Six yearly schedules and both sets of flag props matched. Production React created 20,000 flag elements in 1.17 ms versus 6.88 ms median over nine runs. The separate seasonal build went from 35,560 to 34,598 gzip bytes with normalized JSON. Installed builds still load the previous published asset until a future seasonal deployment.
- **Build.** At 9befe144, five direct dependencies remained out of twelve. An isolated npm ci and build reproduced the working module including notices. Changing gzip block size and grouping similar content saved 6,060 bytes. All 168 text and icon entries and four other embedded payloads matched after decompression.

## Runtime experiments

- **Spelling.** Compared all 123,702 English entries and compound rules. Over five builds with a simulated scheduler, the median longest uninterrupted batch fell from 36.97 ms to 4.68 ms. Total elapsed time includes yields to the host.
- **Styles.** Lyrics shadow roots skip 722,772 characters of embedded font CSS per clone. A mock stylesheet with 400 rules sharing ten target selectors reduced initial queries from 800 to 10. Over 100 add/remove cycles, document queries fell from 80,000 to 2,000. Rule removal, external selector edits and teardown preserved the expected selectors.
- **Decoder.** With decoder calls stubbed to isolate sample preparation, 6,000 packets used 190 allocations versus 6,060, taking 2.31 ms versus 5.70 ms median across eleven runs. All 2,000 generated packets with one to four byte length fields matched. Repeated the full frame comparison using the real OpenH264 WASM.
- **Drafts.** A 300-line, 3,600-unit draft took 1.71 ms to compress and 0.58 ms to unpack versus 4.35 ms and 1.24 ms. Direct string concatenation initially slowed compression. Bounded UTF-16 buffers and typed dictionary tables preserved the encoding for 806 samples. Another 400 code streams matched the old decoder, including errors. Reusing serialized content cut median save preparation from 0.34 ms to 0.18 ms. Mock storage matched on 72 writes under normal, compressed and exhausted quota conditions.

## Follow-up measurements

Profile long sessions, seek-heavy playback, large TTML drafts and low-end GPU rendering in Spotify. Check local cover orientation and color across video transitions. Include offline startup and a clean dependency install in release validation.
