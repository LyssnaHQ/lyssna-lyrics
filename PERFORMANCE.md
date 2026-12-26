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
| 217fdca1 | Group English emoji aliases by prefix | 2,828,376 | 1,434.24 |
| 0a415c55 | Keep icon data local and out of the seasonal build | 2,828,376 | 1,434.09 |
| fb82fb9c | Decode offline readings by Unicode page | 2,827,011 | 1,432.62 |
| d0e1a4c3 | Track the last syllable during romanization | 2,827,198 | 1,432.70 |
| bdb0af88 | Specialize dictionary expansion and suggestions | 2,823,057 | 1,430.77 |
| 1f625d7d | Filter spelling edits by adjacent letters | 2,823,971 | 1,431.27 |
| fc983415 | Keep only the artwork and video renderer | 2,815,924 | 1,429.47 |
| 82436344 | Eliminate duplicate cover blur and final copies | 2,815,035 | 1,429.33 |
| 8471af79 | Share shader state | 2,814,105 | 1,429.21 |
| 6761838c | Release source textures after blur | 2,813,127 | 1,429.01 |
| e11700f1 | Compile respelling chains and share prefix lookup | 2,800,326 | 1,428.40 |
| c7f0614b | Process each timed word once | 2,800,247 | 1,428.40 |
| b674de6f | Index syllable and gap selections by line | 2,800,364 | 1,428.42 |
| 83b3ec19 | Reuse offscreen editor placeholders | 2,800,650 | 1,428.64 |
| 674c8f9a | Cancel obsolete artwork requests | 2,800,882 | 1,428.73 |
| 17e85152 | Write stereo blocks in the capture worklet | 2,801,257 | 1,428.91 |
| b14de73a | Defer spectrum tables and skip unused bins | 2,801,345 | 1,429.06 |
| 401b07c1 | Pair FFT samples and reuse rotations | 2,801,883 | 1,429.35 |
| e8bb254b | Share PCM range conversion | 2,802,244 | 1,429.42 |
| ff476f2a | Share identical license terms | 2,778,631 | 1,429.42 |
| 39b098c2 | Pack script sources and resolve audio keys once | 2,768,760 | 1,428.83 |
| 3ee5c793 | Split and compact GLSL sources | 2,767,867 | 1,428.60 |
| ce5a6f7f | Reuse sorted timing boundaries between edits | 2,768,129 | 1,428.69 |
| aa4970e6 | Index durations for playlist lookups | 2,768,491 | 1,428.82 |
| f2cb6609 | Process beat filters in blocks | 2,768,595 | 1,428.83 |
| 71756c99 | Batch tempo search and rescore candidates | 2,769,531 | 1,429.53 |
| 1126a0e1 | Share work scheduling for imported audio and spelling | 2,769,581 | 1,429.56 |
| feb26be5 | Filter recording alignment candidates | 2,769,865 | 1,429.70 |
| e6df25dc | Repack six Metropolis weights | 2,754,065 | 1,417.34 |
| af3daa28 | Align lyric words with bitsets | 2,754,521 | 1,417.64 |
| 9696752d | Share review alignment and tokenize draft units directly | 2,754,715 | 1,417.77 |
| 672cc6c7 | Index large singer selections and sections | 2,754,746 | 1,417.97 |
| c1f2cebf | Defer localized section names | 2,754,447 | 1,417.89 |
| ccbf4433 | Parse single-run words directly | 2,754,657 | 1,418.05 |
| 4b8c235e | Split review passes and group missing lines | 2,754,896 | 1,418.29 |
| 120376b5 | Reuse review word counts and voices | 2,755,004 | 1,418.35 |
| e22e1c90 | Skip settled Simple and Apple frames | 2,755,319 | 1,418.47 |
| 5e0622c0 | Allocate motion state on demand | 2,755,448 | 1,418.57 |
| 6560fed4 | Cache letter wave falloff | 2,755,468 | 1,418.61 |
| a07e3f54 | Bound rewind work by vocal end times | 2,755,801 | 1,418.74 |
| 40c49f0a | Trim the WebAssembly engine and bindings | 2,703,760 | 1,388.90 |
| 5a430d61 | Pack body fields directly | 2,704,047 | 1,388.94 |
| 19a71c70 | Read engine outputs in place | 2,704,068 | 1,388.64 |
| 209d2e7a | Write inputs into engine memory | 2,703,907 | 1,388.62 |
| cf21a64d | Share one TypeScript motion engine across hosts | 2,653,375 | 1,350.67 |
| 82bb8533 | Share obstacle geometry across words | 2,653,559 | 1,350.74 |
| ee4084f2 | Select obstacle exits in one pass | 2,653,478 | 1,350.72 |
| fae7cad5 | Skip distant and losing placement candidates | 2,653,586 | 1,350.77 |
| c74843f4 | Omit unused PostScript glyph names | 2,641,398 | 1,341.38 |
| 1099cf9b | Check word timing without string keys | 2,641,408 | 1,341.36 |
| 6aa4f048 | Reuse timing labels in the creator | 2,641,473 | 1,341.42 |
| 8659d25d | Preserve observers across line edits | 2,641,588 | 1,341.45 |
| 06008abc | Reuse unchanged lyric elements | 2,642,592 | 1,341.79 |
| 54ec2092 | Copy offscreen heights by index | 2,642,601 | 1,341.80 |
| 3b67b242 | Repack ten WOFF2 streams | 2,641,193 | 1,340.52 |
| ce60d565 | Merge overlapping clock times near the last edit | 2,641,260 | 1,340.57 |
| be6c2ee2 | Fill spectrogram colors between gain thresholds | 2,641,444 | 1,340.64 |
| ce58f7c8 | Accelerate peak pairs and interpolation | 2,641,523 | 1,340.66 |
| 5c0c0b08 | Limit export buffers to 1,000 columns | 2,641,857 | 1,340.85 |
| 236a57b1 | Track recording coverage by output column | 2,641,861 | 1,340.85 |
| 88266991 | Calculate visualiser contacts without temporary arrays | 2,641,891 | 1,340.89 |
| 5d4525fc | Encode live visualiser peaks once per bar | 2,641,990 | 1,340.94 |
| 2de98c8b | Compile JSX directly to host React calls | 2,619,632 | 1,338.19 |
| a1f63b51 | Reuse vocal ranges during edits | 2,620,220 | 1,338.43 |
| aa93126c | Score timing assistance in a seven-slice ring | 2,620,356 | 1,338.52 |
| e4ca3a95 | Pack player artwork with shared assets | 2,610,641 | 1,338.06 |
| 5a9324a7 | Reuse unchanged spans during edits | 2,610,714 | 1,338.12 |
| 77999850 | Index ordered and paired vocals directly | 2,611,053 | 1,338.28 |
| 62e28c30 | Cache authored end labels | 2,611,052 | 1,338.29 |
| 35ed267a | Check clipping while converting to PCM | 2,611,198 | 1,338.39 |
| a68d110f | Share filtered samples across recording offsets | 2,612,043 | 1,338.89 |
| 277ae702 | Isolate capture batches and scan silence directly | 2,612,185 | 1,338.89 |
| 2b77ecbc | Reuse capacity for long silent batches | 2,612,455 | 1,338.98 |
| de6562a9 | Write PCM directly into tiles | 2,612,536 | 1,338.99 |
| 75703314 | Assemble WAVs from private views | 2,612,536 | 1,339.00 |
| a63fb486 | Reject impossible click repairs early | 2,612,837 | 1,339.20 |
| 9da6a00c | Append new audio without overlap probes | 2,612,960 | 1,339.26 |
| 77d03f32 | Skip unnecessary vocal lane indexing and sorts | 2,613,338 | 1,339.43 |
| 26423669 | Reuse draft readings during drag previews | 2,613,405 | 1,339.47 |
| c8456213 | Share common CSS between views | 2,612,257 | 1,338.66 |
| 33ed84c0 | Align deflate blocks with asset groups | 2,610,065 | 1,335.93 |
| 00aa8477 | Score imported readings with bit vectors | 2,610,572 | 1,336.32 |
| aa2cf27a | Index lowercase letters per import | 2,610,615 | 1,336.35 |
| 8e619008 | Bound the search by the best distance | 2,610,637 | 1,336.39 |
| 1b992492 | Reuse repeated lines and adjacent pairs | 2,610,990 | 1,336.56 |
| 090f7bb5 | Score short readings in one block | 2,611,239 | 1,336.72 |
| 31a35fa3 | Share the suffix index across word and line reviews | 2,610,962 | 1,336.62 |
| 030035d6 | Compare review words without temporary lists | 2,611,455 | 1,336.82 |
| 0505eff7 | Compare submission timing directly | 2,612,279 | 1,337.08 |
| 6957b49e | Build word units during segmentation | 2,612,334 | 1,337.11 |
| 75578076 | Share splits for one lyric conversion | 2,612,324 | 1,337.13 |
| 11699dfc | Emit timed parts directly and simplify comma detection | 2,611,944 | 1,337.00 |
| 1f016f5d | Limit searches to nearby audio boundaries | 2,611,972 | 1,337.02 |
| f20a3f62 | Reuse the Opus decode plane per tile | 2,611,993 | 1,337.04 |
| 9b03abf0 | Compact chronological ranges and share tile selection | 2,612,202 | 1,337.24 |
| c191e38f | Resample stereo packets and mix directly into probes | 2,612,283 | 1,337.38 |
| 81475f78 | Pass JSON across the romanization worker boundary | 2,612,321 | 1,337.40 |
| a4cff081 | Reuse repeated automatic readings within a song | 2,612,840 | 1,337.68 |
| aa41e9f3 | Retain singer colors across timing edits | 2,613,298 | 1,337.87 |
| 64c9736e | Reuse repeated headings when resolving singer colors | 2,613,378 | 1,337.89 |
| 18afcc64 | Cache Japanese detection alongside row timing | 2,613,407 | 1,337.90 |
| 5d8faba0 | Project only visible lane fields into word labels | 2,613,477 | 1,337.93 |
| 6883d355 | Format editor times and reuse unchanged spectrogram rows | 2,614,605 | 1,338.39 |
| 01584624 | Transform redundant Inter side bearings in WOFF2 | 2,613,025 | 1,337.14 |
| c413b52b | Pack dictionaries and skip unmatched phonetic rules | 2,610,961 | 1,334.16 |
| e4fe779c | Sort playlist scores with stable numeric positions | 2,611,587 | 1,334.62 |
| aec72eaf | Reuse saved recording details, search text and ranking | 2,612,387 | 1,335.12 |
| 0ac7dc38 | Precompute playlist dates and artist names | 2,612,734 | 1,335.44 |
| d918ba15 | Share individual event registrations | 2,611,178 | 1,335.33 |
| a3a5f19b | Separate terms storage from release UI | 2,611,178 | 1,336.30 |
| 419bccd0 | Share just the catalogue for companion requests | 2,611,514 | 1,336.55 |
| 062e1f4b | Separate file downloads from recording exports | 2,611,304 | 1,336.12 |
| 1b17bb93 | Reuse unchanged creator lines during edits | 2,611,462 | 1,336.18 |
| 97f9cdc2 | Track moved line openings and avoid spread limits | 2,611,508 | 1,336.16 |
| f411a81d | Share adjacent prefixes in offline scripts | 2,607,667 | 1,333.50 |
| 98ea4a5d | Omit singleton reading IDs and scan pages once | 2,607,339 | 1,333.17 |
| 44a4be6a | Cache offline spacing classes by page | 2,607,499 | 1,333.25 |
| 1473e7f3 | Reuse Hangul initials and vowels | 2,607,519 | 1,333.25 |
| 977269eb | Isolate line timing and single readings | 2,607,686 | 1,333.41 |
| c977fd17 | Parse split readings and interpolate missing starts | 2,607,617 | 1,333.37 |
| 07955be0 | Build preview words alongside their readings | 2,607,808 | 1,333.37 |
| 26aedf69 | Emit single reading words directly | 2,608,023 | 1,333.47 |
| 5ab49b12 | Share plain readings with TTML export | 2,608,082 | 1,333.54 |
| f0ea7d7c | Bound direction classification and stop at decisive majorities | 2,608,453 | 1,333.72 |
| 140a9c36 | Store plain SVG paths as strings | 2,608,266 | 1,333.28 |
| 7dadca80 | Share icon rendering and simplify class setup | 2,608,285 | 1,333.31 |
| 04f01b33 | Index static assets after sorting at build time | 2,606,770 | 1,332.41 |
| f8c53551 | Isolate creator timing input and section boundaries | 2,606,770 | 1,332.44 |
| 01d010fd | Scan tap targets without collecting timestamps | 2,606,754 | 1,332.43 |
| 608c17de | Copy single word edit arrays directly | 2,606,802 | 1,332.42 |
| 4e88512d | Reuse the edit draft when advancing | 2,606,885 | 1,332.49 |
| 1019631f | Iterate prediction inputs by index | 2,606,924 | 1,332.50 |
| a6b863e0 | Reuse adjacent singer lists within one scan | 2,606,948 | 1,332.50 |
| 68ffc976 | Skip ends behind the predicted start | 2,606,954 | 1,332.50 |
| 57582bb9 | Separate plain draft parsing | 2,606,997 | 1,332.58 |
| 6467982a | Isolate source import and bracket handling | 2,606,997 | 1,332.53 |
| c4c7a458 | Index generated vocals and candidate leads | 2,607,268 | 1,332.55 |
| 59c87dcc | Skip expired words during reading assignment | 2,607,333 | 1,332.59 |
| 83fd4d04 | Assemble imported lines in one pass | 2,607,437 | 1,332.63 |
| 6af3f5fc | Apply readings to freshly created words | 2,607,497 | 1,332.72 |
| 3f529e01 | Delay bracket copies and compact punctuation | 2,607,478 | 1,332.73 |
| 601687e1 | Share revision descriptors and parent paths | 2,605,433 | 1,332.64 |
| 73819e9b | Index submenu badges on first use | 2,605,511 | 1,332.73 |
| 92cdfa9c | Merge badge installation and expiry scans | 2,605,479 | 1,332.75 |
| 76bc7f5c | Resolve New and Updated without a set per row | 2,605,480 | 1,332.74 |
| 8b761326 | Match only the needed settings search fields | 2,605,624 | 1,332.86 |
| 7d17068e | Skip control preparation on inactive tabs | 2,605,754 | 1,332.95 |
| 4657d6a2 | Extract panel row preparation and restoration | 2,606,015 | 1,332.99 |
| c12280a5 | Separate the gravity scene from lyric rendering | 2,605,831 | 1,333.10 |
| 8b08c68c | Reuse measured words between frames | 2,606,019 | 1,333.19 |
| dec44b59 | Reuse gravity bodies during placement | 2,606,153 | 1,333.25 |
| 6c547f47 | Wrap rows without intermediate index arrays | 2,606,195 | 1,333.26 |
| a4463f32 | Reuse trail points and distances | 2,606,378 | 1,333.43 |
| af6dd450 | Share spring coefficients across letters | 2,606,815 | 1,333.65 |
| c932d127 | Share precise CSS and SVG number formatting | 2,606,800 | 1,333.71 |
| 78025bf9 | Split SVG URLs and path tables in the text archive | 2,606,548 | 1,333.42 |
| f31bab37 | Pack and read script pages as bytes | 2,605,958 | 1,333.19 |
| ec15f0ee | Apply reading edits in one pass | 2,606,097 | 1,333.21 |
| 55258003 | Merge syllables in one pass | 2,606,239 | 1,333.26 |
| 749135de | Write split pieces into the target line | 2,606,229 | 1,333.26 |
| 5fe55036 | Read dictionary offsets directly | 2,606,261 | 1,333.25 |
| 8d7efada | Reuse unchanged draft timings | 2,606,714 | 1,333.39 |
| 6f734124 | Avoid rebuilding unchanged automatic splits | 2,606,851 | 1,333.42 |
| 8a80eae1 | Skip segmentation for simple graphemes | 2,607,074 | 1,333.47 |
| f8845f91 | Consolidate Creator shortcuts and clipboard events | 2,606,679 | 1,333.73 |
| 5529e2fe | Share playbar and sidebar selectors | 2,606,268 | 1,333.62 |
| 18ba19ea | Skip playbar searches for text-only updates | 2,606,278 | 1,333.62 |
| 0910a59d | Reuse spectrogram icons and captions | 2,605,295 | 1,333.71 |
| 4e207051 | Rebuild corrected words in one pass | 2,605,362 | 1,333.75 |
| 54ce39c4 | Scan ordered cuts across beat boundaries | 2,605,808 | 1,333.87 |
| aadcb208 | Share word grouping outside animation code | 2,605,826 | 1,333.91 |
| c87a6c79 | Reuse playback syllables across repetitions | 2,606,336 | 1,334.07 |
| a1e8107d | Reuse live motion preferences per document | 2,606,055 | 1,334.05 |
| 49292b2b | Share topbar anchors and stop at the first bell | 2,605,622 | 1,333.94 |
| 93941371 | Reuse menu selectors and scan matching elements | 2,605,100 | 1,333.90 |
| d1875556 | Stop sidebar and playlist searches early | 2,604,847 | 1,333.91 |
| 52c58780 | Scan mutation lists without spreading them | 2,604,919 | 1,333.94 |
| 2fdc8cf8 | Resolve each recording group once | 2,605,123 | 1,334.03 |
| 19350fc0 | Collect recorded playlist files in one pass | 2,605,172 | 1,334.05 |
| 3d3b9c40 | Skip unused playlist diagnostics and legacy scans | 2,605,372 | 1,334.12 |
| 5dd2b95b | Group recording inventory by storage generation | 2,605,683 | 1,334.18 |
| c9301e30 | Skip redundant recording alias scans | 2,605,867 | 1,334.23 |
| e57b9d61 | Share Spotify URI validation | 2,605,626 | 1,334.22 |
| 9df8577c | Separate playlist identity from playback checks | 2,605,830 | 1,334.26 |
| fd81390c | Reuse the recording index for playlist lookups | 2,605,833 | 1,334.22 |
| c4b0ce20 | Share standard function bindings in the main build | 2,585,707 | 1,333.56 |
| 2104557e | Prepare spline segments and rest samples with each preset | 2,585,745 | 1,333.64 |
| 6888e396 | Apply the letter wave only to reached slots | 2,585,817 | 1,333.68 |
| 905e5db5 | Share translation selection and line normalization | 2,585,876 | 1,333.71 |
| aed65ebe | Reuse the translation query encoder | 2,585,859 | 1,333.71 |
| 510c9344 | Reuse spectrogram control elements across viewport updates | 2,585,888 | 1,333.77 |
| e31d2138 | Reuse creator footer buttons while resizing | 2,585,875 | 1,333.76 |
| 4f2075e3 | Process eight bytes per ZIP checksum step | 2,586,071 | 1,333.95 |
| c8d75dae | Write ZIP timestamp flags directly | 2,586,055 | 1,333.93 |
| b18630e7 | Use native private animation state | 2,585,330 | 1,333.79 |
| 619db432 | Seek past completed word animations | 2,585,344 | 1,333.80 |
| 77828e33 | Reuse the line fill endpoints | 2,585,328 | 1,333.80 |
| c167c85a | Queue only unfinished line fills | 2,585,315 | 1,333.79 |
| 7040b493 | Reuse Wrapped artist credits and picture lookups | 2,585,307 | 1,333.81 |
| 92a53019 | Collect Wrapped ranks and titles in one pass | 2,585,291 | 1,333.82 |
| 9639ebb9 | Skip unused picture and text processing | 2,585,106 | 1,333.82 |
| 959bad76 | Stop Wrapped preloading at the next track | 2,585,253 | 1,333.88 |
| 9d182891 | Parse bounded Wrapped lists in one pass | 2,585,283 | 1,333.90 |
| 76c30ee5 | Walk ordered recording gaps once | 2,585,299 | 1,333.92 |
| fa7693e9 | Skip identical crossfades | 2,585,326 | 1,333.93 |
| f8b6d300 | Isolate recording tile writes | 2,585,170 | 1,333.89 |
| e3eca6b7 | Reuse metadata within a recording transaction | 2,585,344 | 1,334.13 |
| 3e356a5a | Read metadata and tiles from one snapshot | 2,585,430 | 1,334.30 |
| e360f7c4 | Wait once per recording lookup task | 2,585,499 | 1,334.33 |
| b51256fc | Share standard constructors and typed arrays | 2,579,459 | 1,331.73 |
| 116b45b4 | Keep Genius link validation in production | 2,579,683 | 1,331.82 |
| 8c6b5304 | Select replay clips without sorting | 2,579,741 | 1,331.80 |
| 35302719 | Only merge legacy gaps during clip selection | 2,579,927 | 1,331.95 |
| 6b8e5850 | Share recording metadata storage | 2,579,793 | 1,332.04 |
| 4dfada86 | Batch stored recording codes | 2,580,011 | 1,332.18 |
| 5de63463 | Share local JSON reads and writes | 2,578,488 | 1,331.97 |
| 5984ae8a | Share storage fallbacks and creator notifications | 2,576,486 | 1,331.58 |
| 5da614fe | Clean animator values and select a single preset | 2,576,606 | 1,331.57 |
| 630e2866 | Generate related slider definitions together | 2,575,697 | 1,331.57 |
| c7328653 | Merge settings without an intermediate copy | 2,576,003 | 1,331.68 |
| a205e554 | Read direct flags without full normalization | 2,576,089 | 1,331.66 |
| 7d91b9a9 | Stop counting Wrapped words at display limits | 2,576,119 | 1,331.84 |
| 9455738d | Skip duplicate Wrapped counter updates | 2,576,251 | 1,331.87 |
| ce8f699a | Reuse story layout metadata | 2,576,237 | 1,331.72 |
| f99f873f | Bound card artwork and reuse download data | 2,576,328 | 1,331.97 |
| 6dcdca19 | Skip intermediate arrays while sizing lines | 2,576,315 | 1,331.97 |
| 6d09c6a2 | Bind repeated JSX tag names once at build time | 2,561,859 | 1,331.17 |
| 6c4a5e22 | Parse animator presets directly and share the byte decoder | 2,561,839 | 1,331.17 |
| 9d5dbbf3 | Isolate the Creator row clock and reuse idle rows | 2,562,397 | 1,331.48 |
| ec34fafd | Compare Genius timing sequences without flat arrays | 2,562,607 | 1,331.59 |
| 9ff8834b | Share event cancellation and propagation handlers | 2,558,536 | 1,331.11 |
| f6d35477 | Consolidate bounded cache writes and trimming | 2,557,423 | 1,330.87 |
| 85a16434 | Keep newer requests when stale gallery lookups fail | 2,557,172 | 1,330.83 |
| 0de2aae1 | Share base-62 Spotify ID conversion in eight-digit groups | 2,557,244 | 1,330.89 |
| 6293b04d | Share byte formatting with an older-client fallback | 2,557,191 | 1,330.94 |
| dca1b53a | Decode required metadata fields and collect recording codes in one pass | 2,557,300 | 1,330.86 |
| c44345a3 | Validate artwork barcodes before padding | 2,557,352 | 1,330.89 |
| ec37cf73 | Write spectrogram colors directly and share the preview table | 2,557,251 | 1,330.82 |
| c2108d49 | Assemble playable queues without intermediate track arrays | 2,557,515 | 1,330.94 |
| 19b777bc | Skip copying cached playlist pages for playback | 2,557,516 | 1,330.95 |
| 4f29317f | Reuse URI tags and normalized names for local files | 2,557,583 | 1,330.98 |
| 9e871ecc | Share release selection and ISRC checks | 2,557,491 | 1,330.97 |
| 6e95ae23 | Parse timestamps once per LRC row | 2,557,541 | 1,331.00 |
| 34bb93af | Skip unused timing inputs and assemble vocal lines directly | 2,557,558 | 1,331.01 |
| 1c531c0f | Skip unbracketed Genius text and slice nested backing groups | 2,557,691 | 1,331.19 |
| 940a2e5a | Streamline draft imports and reuse complex grapheme splits | 2,558,186 | 1,331.30 |
| 65c4f39b | Forward repeated browser and clock calls in the main bundle | 2,544,908 | 1,330.35 |
| 023196fa | Move playlist matching out of the view and reuse name lookups | 2,545,351 | 1,330.61 |
| c77b62a0 | Share whitespace cleanup and scan section labels once | 2,545,081 | 1,330.52 |
| 0a9bde82 | Separate standalone lookup settings from animation and UI | 2,545,277 | 1,330.54 |

## Clean builds at 6761838c

Compared Git archives on the same Windows machine with `npm ci --ignore-scripts --prefer-offline`. Master installed 41 packages with 11,147 files totaling 198,541,234 bytes. The branch installed 19 packages with 825 files totaling 69,781,418 bytes. The checked-in [subsets and licenses](vendor/README.md) added 405,671 bytes across 23 files. All twelve direct runtime packages are gone. Three direct development dependencies remain. Host React and optional downloads still apply.

The archived branch built the same module SHA-256 as the working checkout. The archived master module was 3,883,072 bytes. Gzipping the complete modules with Node defaults gave 1,622,209 and 1,441,708 bytes. Median construction time for Node's `vm.SourceTextModule` fell from 41.90 to 30.63 ms over 21 alternating runs per revision. This measures parsing without linking or running the plugin.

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
- **Emoji.** All 1,988 names and 12,532 prefixes kept the original suggestion order. Median preparation per two-character prefix fell from 0.499 to 0.00159 ms across nine runs over 219 groups. Including the previously missing license cost 683 bytes overall.
- **Seasonal packaging.** The first local icon table inadvertently entered the separate event bundle, raising it to 41,882 gzip bytes. Restricting icon inclusion to chunks that use the icon module brought the clean build back to 34,598 bytes.
- **Reading pages.** The uncompressed table fell from 82,678 to 56,075 bytes. Median setup fell from 0.234 to 0.072 ms. All 151,072 comparisons matched. Remembering the preceding syllable brought the median for 20,000 short Han strings from 37.18 to 11.77 ms and for 600 long strings from 82.43 to 12.82 ms.

## Runtime experiments

- **Spelling.** Compared all 123,702 English entries and compound rules. Over five builds with a simulated scheduler, the median longest uninterrupted batch fell from 36.97 ms to 4.68 ms. Total elapsed time includes yields to the host.
- **Styles.** Lyrics shadow roots skip 722,772 characters of embedded font CSS per clone. A mock stylesheet with 400 rules sharing ten target selectors reduced initial queries from 800 to 10. Over 100 add/remove cycles, document queries fell from 80,000 to 2,000. Rule removal, external selector edits and teardown preserved the expected selectors.
- **Decoder.** With decoder calls stubbed to isolate sample preparation, 6,000 packets used 190 allocations versus 6,060, taking 2.31 ms versus 5.70 ms median across eleven runs. All 2,000 generated packets with one to four byte length fields matched. Repeated the full frame comparison using the real OpenH264 WASM.
- **Drafts.** A 300-line, 3,600-unit draft took 1.71 ms to compress and 0.58 ms to unpack versus 4.35 ms and 1.24 ms. Direct string concatenation initially slowed compression. Bounded UTF-16 buffers and typed dictionary tables preserved the encoding for 806 samples. Another 400 code streams matched the old decoder, including errors. Reusing serialized content cut median save preparation from 0.34 ms to 0.18 ms. Mock storage matched on 72 writes under normal, compressed and exhausted quota conditions.
- **English suggestions.** The 12 KiB letter index filters second edits once the search order is fixed. Construction with the simulated scheduler took 30.45 ms median versus 37.09 ms synchronous nspell, with 4.40 ms median longest batch. All 123,702 sets of flags, both compound patterns and 3,650 suggestion lists matched. One seeded comparison of 3,400 edited entries took 2.96 s versus 15.58 s. Another 250 random misses took 0.28 s versus 10.53 s. The first implementation without the index took 317 ms for 18 difficult misses. The final version took 26 ms median on that smaller group.
- **Ambience.** Captured calls from both Vite-built renderers using generated inputs, simulated video callbacks, crossfades, resizing and seeks. Replayed the draws with GLSL syntax adapted for desktop OpenGL 3.3. All 135 RGBA outputs matched byte for byte across three configurations. For the WebGL2 configuration, shader compilations fell from 14 to 8, first-cover draws from 22 to 11, total draws from 474 to 433 and recorded WebGL calls from 5,039 to 2,841. After a 1024-square cover upload, retained texture requests fell by 4,194,304 bytes. Driver memory, GPU time, actual browser uploads and Spotify playback remain unmeasured.
- **Respelling.** Compiled 2,113 ordered entries to 2,001 final words. A flat dictionary reduced module size but added 2.57 kB gzip. Sharing lazy prefix groups with emoji reduced both sizes. All entries, 12,532 emoji prefixes and 2,400 generated lines matched. Across eleven runs of 800 lines, median processing fell from 7.24 to 5.11 ms for words, 7.10 to 4.87 ms for lines and 14.30 to 6.65 ms for syllables.
- **Creator selections.** All 500 generated ranges matched. Preparing those ranges took 4.84 ms versus 6.21 ms. Over nine runs, 14,400 membership checks on 3,384 selections including index construction took 0.58 ms versus 18.75 ms median.
- **Offscreen rows.** Production React element creation for 500 passes over 300 placeholders took 2.45 ms versus 16.23 ms median over thirteen runs. Compared keys, children and heights across 3,000 slots, including 174 drag targets. No DOM layout or reconciliation time is included.
- **Artwork changes.** In a simulated burst of 60 remote requests completed in reverse order, only the latest image reached upload, down from all 60. Repeated with delayed bitmap decoding, fallback image elements and video taking over. Replayed all 135 GPU frames with identical results.
- **Audio capture.** A fractional end time initially closed a recording one block early. Comparing against the final sample in each block fixed the discrepancy. All 14,120 simulated messages matched over five sample rates with gaps, pauses, resumption and track changes. For 20,000 blocks of 128 frames at 48 kHz, median processing across eleven runs fell from 91.37 to 3.42 ms while buffering and 109.82 to 11.18 ms while recording. Timings exclude messaging costs.
- **Spectrum.** Vite-built module evaluation fell from 1.09 to 0.002 ms median over 24 runs by deferring FFT tables to first use. For 300 columns at 48 kHz and 160 rows over nine runs, median mono time fell from 35.06 to 27.27 ms and stereo from 34.93 to 27.27 ms. Voice mode changed little. All 158,184 float values matched across six sample rates, four resolutions and both modes.
- **FFT rotations.** Computing input pairs while applying the taper was faster than a separate pass. Grouping blocks by frequency reused each rotation and allowed skipping the middle of a stereo transform. Comparing to 17e85152, all 794,508 values matched at eleven sample rates and nine resolutions. For 300 columns the median over nine runs fell from 34.52 to 18.90 ms for mono, 34.98 to 19.15 ms for stereo and 22.78 to 15.54 ms for voice.
- **PCM ranges.** Compared mono, stereo and peak outputs across 300 generated ranges at both supported depths. Over eleven runs of 64 seconds of 48 kHz 24-bit samples, medians fell from 22.01 to 10.38 ms for mixing, 23.30 to 8.91 ms for stereo copies and 20.06 to 7.87 ms for peaks. The loops exclude storage and codec time.
- **Notices.** Each of 28 original sections retained its introduction and matching terms in order, allowing different line wrapping. Kept Lucide's combined notice separate. Shared terms saved 23,613 bytes before gzip and 342 bytes after gzip on the complete bundle. The executable payload was unchanged.
- **Workers.** The first attempt increased Vite gzip by 1.19 kB by pulling the recording alias search into the worker. Resolving the URI once before dispatch saved 9,871 bytes and 0.59 kB gzip against ff476f2a. All six other script bodies, 169 earlier assets and 72 generated audio responses matched, with storage simulated. A clean build of 39b098c2 matched the working module hash. The event build stayed at 34,598 bytes.
- **Shader files.** Packing GLSL in the common archive raised Vite gzip by 1.11 kB. Keeping each shader as its own file with whitespace removed at build saved 893 bytes and 0.23 kB gzip. All 135 GPU replay outputs matched.
- **Editor clock.** Compared 86,553 boundaries in 180 drafts, including ties, partial timing and out-of-order edits. The median for 120 single-line edits in a 500-line draft over eleven runs fell from 24.26 to 5.02 ms in order and from 46.50 to 19.42 ms with overlapping vocals and readings.
- **Playlists.** Compared all 52,405 lookup priorities across 500 generated playlists. Eager sorting slowed missing-duration lists from 0.657 to 0.816 ms. Lazy indexing avoided the sort in that case. Across fifteen runs of 2,000 tracks and 2,000 recordings, medians fell from 2.75 to 0.86 ms with mixed durations and 59.08 to 0.67 ms with disjoint durations. Network time is excluded.
- **Beat filters.** Compared 20,702 onsets in 40 streams with overlaps, gaps, fractional rates and the ten-minute limit. Over nine runs processing 90 s of 48 kHz samples took 8.38 ms versus 84.11 ms for one buffer and 9.44 ms versus 85.42 ms for 128-frame chunks.
- **Tempo search.** Repeated rotation of individual hits took 250 ms for 4,096 onsets versus 434 ms with direct trigonometry. Batching adjacent rates, trimming the search and checking potential winners directly took 46.83 ms versus 431.30 ms over seven alternating runs. With a tap hint the medians were 6.31 and 14.60 ms. All 720 final lists matched exactly. The largest observed difference across 856,771 preliminary scores was below 0.000000001. This is empirical. The search keeps a 0.0002 margin and falls back to direct scoring for long gaps, uneven grids and weak normalization.
- **Imported audio.** Across seven runs on 60 s at 48 kHz, fallback timer counts fell from 10 to 1 for tempo preparation, 28 to 1 for 3,600 waveform buckets, and 76 to 13 for 300 voice columns. The median longest uninterrupted batch rose from 0.81 to 2.04 ms for the waveform. With immediate simulated yields, 120 s tempo preparation fell from 10.93 to 5.66 ms. CPU times for spectrum and waveform changed little. All compared buffers matched across eight rates and two channel counts. Rechecked dictionary flags and 468 suggestion lists.
- **Recording alignment.** All 1,320 results matched across eleven sample rates with silence, noise, repeated signals and partial coverage. For a clean 48 kHz probe, median matching time across nine runs fell from 5.35 to 3.93 ms and one side of a gap from 4.63 to 1.88 ms. Caching the entire filtered search range reached 1.37 ms but used about 180 kB extra per probe. Kept the smaller version.
- **Fonts.** Expanding the original CFF subroutines before WOFF2 compression saved 11,848 font bytes and 15,800 module bytes. The expanded CFF tables grew by about 62 kB. All 1,908 expanded glyph programs and 11,052 FreeType raster comparisons matched, including widths and bounds at six sizes. Median load across 25 runs for the six fonts was 1.36 ms versus 1.45 ms. Kept all glyphs, names and hints. To reproduce from 97c12d5b, use fontTools 4.69.1 with Brotli 1.2.0. Open each file with `TTFont(path, recalcTimestamp=False)`, call `font["CFF "].cff.desubroutinize()`, then `font.save(path)`. These tools are only needed for repacking.
- **Word alignment.** A direct one-edit comparison took 4.77 ms versus 120.47 ms for 615 edited words. Reverse bitset LCS with cached matches took 0.36 ms versus 119.95 ms for edits and 0.045 ms versus 123.4 ms for identical input over five runs. Checked 50,000 word pairs, 700 full alignments and 121,300 indexed lists with repeats and ties. A Uint32 implementation was faster for 320 words but took 1.70 ms versus 1.32 ms for 2,000 edited words.
- **Genius.** Shared styles and alignment across a review. Compared 14,000 multilingual tokenizations, 560 draft transformations and 1,190 section cases. Over eleven runs of 240 generated lines the review median dropped from 10.15 to 5.79 ms, section placement from 9.00 to 7.40 ms and singer fill from 3.29 to 2.07 ms. A separate section scan reduced a 500-line placement without voices from 10.45 to 8.14 ms.
- **Singer edits.** All 710 changes matched, including object reuse. Over eleven runs on 7,000 units across 500 lines, medians fell from 17.37 to 0.59 ms in one section and 16.85 to 0.76 ms with ten lines per section. A single-line edit took 0.0075 ms versus 0.0066 ms.
- **Section aliases.** Putting aliases and device logos in the shared archive saved 4,122 bytes but added 1.97 kB gzip. Rejected after comparing 720 archive orders. Kept the logos as supplied. Building the alias map on demand reduced 200 isolated initializations from 5.25 to 0.85 ms. All 8,465 comparisons matched across 32 parts, 490 localized names and additional inputs.
- **Text import.** All 8,000 random imports and edits and 33,200 single-run splits matched. Compared with c1f2cebf over eleven runs of 360 lines, parsing fell from 11.41 to 1.57 ms for Latin words with punctuation and 12.59 to 7.54 ms across mixed scripts. Reapplying timings in the latter took 9.68 ms versus 24.56 ms.
- **Change lists.** Separating section review from lyric comparisons cut section comparison from 0.131 to 0.052 ms over eleven runs of 240 lines. Checked 2,640 results. Grouping missing lines matched 1,005 more cases including order and object reuse. Inserting 500 candidates into 500 lines took 0.41 ms versus 1.85 ms, and 2,000 into 5,000 took 1.39 ms versus 19.70 ms.
- **Review metadata.** Reusing word counts and singer selections matched 7,840 transformations, including nested and malformed brackets. The 240-line review median over eleven runs fell from 5.14 to 4.08 ms. Translation fell from 2.06 to 1.76 ms.

## Motion and gravity

- **Settled layers.** A simulated DOM recorded 768,916 matching style and attribute writes in 44,640 frames. The rescheduling decisions also matched across 36 configurations, including seeks, pauses and overlaps. Median time for 1,500 frames over nine runs fell from 6.48 to 2.23 ms for 18 simple syllables per line, 6.70 to 2.92 ms for 12 mixed Apple syllables and 27.25 to 14.39 ms for 18 held Apple syllables.
- **Spring allocation.** Ten animators with two 32-syllable lines of 16 letters each retained 7.45 to 3.41 MB for Apple, 8.12 to 1.90 MB for Simple and 7.54 to 1.67 MB with reduced motion. Default motion rose from 9.94 to 10.02 MB. These are seven-run median Node heap deltas after forced collection. Replacing maps with plain objects slowed setup, so the code creates maps on demand. Median time for 150 mixed setups fell from 4.18 to 3.43 ms for Apple and 3.95 to 3.31 ms for Simple.
- **Letter falloff and seeks.** Reusing distance weights matched 53,040 goals. Across nine runs of 50,000 calls on 16 letters, the median fell from 13.00 to 8.86 ms. The rewind index preserved another 199,469 writes in 4,200 frames. On 2,000 lines, 540 small rewinds fell from 43.45 to 2.62 ms, large rewinds from 31.90 to 29.84 ms and forward playback from 1.84 to 1.80 ms.
- **Intermediate WebAssembly builds.** Keeping the seven used calls and their required exports reduced the engine from 153,390 to 79,423 bytes. All 1,149,684 compared values matched. Packing fields directly and reading results in place matched 28,060 comparisons, including memory growth at 3,200 bodies. From a07e3f54 to 209d2e7a, 50,000 scroll steps fell from 3.97 to 2.18 ms and 400 frames of 40 bodies fell from 20.78 to 15.65 ms. An isolated install at 209d2e7a reproduced the local module byte for byte and built the 34,598-byte seasonal asset.
- **Single engine.** The existing TypeScript path performed better even after those changes. Comparing 209d2e7a with cf21a64d over eleven runs, 50,000 scroll steps fell from 2.25 to 0.47 ms. For 8, 40, 75 and 120 bodies the respective frame batches (1,700, 400, 180, 80) took 4.99 to 2.23, 15.55 to 3.38, 23.25 to 3.69 and 24.19 to 3.42 ms. The plugin no longer compiles a duplicate lyric engine on startup. The Rust source remains for reference.
- **Numerical limits.** The two engines matched exactly on 100,000 scroll positions, velocities and glides each, plus 4,000 blur values. In ordinary 720-frame scenes the largest difference was under 0.00000002. Rounding differences can produce different paths after repeated collisions in cramped layouts. With the real visible word limit, all 981,000 body observations per engine remained finite and inside the stage over 60 scenes of 900 frames. Bounce counts differed (529,555 versus 537,445). Compare motion visually in Spotify, especially in narrow windows.
- **Obstacle geometry.** Reusing bounds, padded rectangles and the largest free radius matched 8,060 scenes. Over eleven runs the median for 500 frames of 40 bodies fell from 4.41 to 2.74 ms. Choosing the nearest obstacle exit directly matched 15,060 scenes and reduced 400 layouts of 40 words from 2.96 to 1.52 ms. A crowded batch of 200 frames with 12 bodies fell from 2.01 to 1.48 ms.
- **Placement.** Rejecting distant words before rotation and stopping at a losing score matched 15,180 scenes including sequential spawns. Placing 80 batches of 45 words took 2.62 ms versus 5.31 ms. For 180 placements among 50 packed words the median fell from 14.01 to 8.89 ms.

## Font and editor updates

- **Variable fonts.** Setting the post table format to 3 in Inter and Vazirmatn saved 9,196 WOFF2 bytes. Tables outside post and the head checksum matched byte for byte. Compared 87,234 shaped glyph positions across directions, seven weights and three optical sizes, plus 8,324 raster samples. Kept all 2,898 glyphs. To reproduce from fae7cad5 with fontTools 4.69.1 and Brotli 1.2.0, open each WOFF2 with `TTFont(path, recalcTimestamp=False)`, set `font["post"].formatType = 3.0` and call `font.save(path)`.
- **Creator highlighting.** Checking times on singing lines produced 4,694,400 identical decisions, including overlaps and partial timing. The median for 6,000 scans of 18 visible rows with 12 units each fell from 63.14 to 6.89 ms across eleven runs. This excludes React and painting.
- **Time labels.** Compared 20,000 rendered elements using production React. Over 600 updates of 18 rows with 13 pairs of labels each, the median for element preparation fell from 7.56 to 2.16 ms for unchanged rows, 8.17 to 3.04 ms for scrolling and 7.78 to 2.84 ms for edits. Including first-time formatting, cold batches were similar at 28.82 and 28.24 ms. Each editor keeps up to 1,024 start and 1,024 end elements.
- **Row visibility.** With simulated observers, alternating 500 and 501 lines for 100 cycles reduced queries and observer creations from 100 to one and observe calls from 50,100 to 550. Checked 253 viewport snapshots per version, including node swaps, track changes, shrinking below the windowing threshold and cleanup.
- **Build check.** At 8659d25d the isolated install produced the same SHA-256 as the working build. The seasonal build stayed at 34,598 bytes. With archived master as the baseline, final modules including notices measured 1,622,209 versus 1,352,042 bytes with Node gzip. Median module construction across 21 alternating runs fell from 42.84 to 30.13 ms. Splitting the editor using a dynamic import increased combined gzip size and emitted separate files. Kept the single module.

## Playback rows and editor timing

- **Row reuse.** Compared 104,580 row outputs in each of two production React workloads with f2afc413, including provisional rows, seeks, voice fades, countdowns and changes in blur. Over 140 updates of 500 lines with a moving 15-line viewport, the renderer created 2,381 fragments instead of 70,000. Median element preparation over nine runs fell from 25.75 to 5.95 ms. With frequent viewport resets, 17,381 fragments took 11.37 ms versus 25.33 ms. These figures exclude DOM work. Cold timings varied. Reading the existing element props halved the extra retained heap to about 28 kB per 500 lines, measured over eleven runs with forced collection.
- **Offscreen heights.** Compared 1,632 immutable snapshots and scroll offsets with 06008abc using simulated visibility and resize observers on 25 to 1,500 rows. The nine-run median for 1,200 two-row visibility changes fell from 14.89 to 0.31 ms at 500 lines and 50.99 to 0.86 ms at 1,500. Indexed lookups also preserved all 104,580 moving-window row outputs.
- **Font streams.** Saved 1,060 WOFF2 bytes and 1,408 module bytes without changing a decoded font table. From 54ec2092, recompress the Brotli payload of each WOFF2 at quality 11 with Brotli 1.2.0. Use generic mode with window 22 except for Inter Cyrillic Extended (generic, 16) and Inter Greek (font, 15). Update the payload and file lengths, pad to four bytes and keep only smaller files.
- **Overlapping edits.** Compared 652,398 distinct clock boundaries and line spans across 520 drafts against 3b67b242. Equal times advance together at the upper bound. Over eleven runs of 120 edits in 500-line drafts, median timing preparation fell from 5.00 to 4.38 ms for ordered rows, 20.24 to 5.52 ms for backing vocals with readings, 34.35 to 6.78 ms for densely overlapping rows and 67.21 to 20.69 ms for shuffled rows. A typed array for every draft slowed the ordered case. Only edits crossing more than the last 64 entries use native typed-array sorting.

## Spectrogram rendering

- **Palette.** Compared every color at 1,086 gains and two volume scales against f9a487e4. All 142,344,192 entries matched. Median initial log setup across 13 fresh imports fell from 5.15 to 0.30 ms and linear from 0.67 to 0.19 ms. Across 64 gain changes, log fell from 31.96 to 5.37 ms and linear from 38.80 to 3.15 ms. Inverting the color thresholds beat recursive subdivision (12.45 and 6.88 ms) and removed the retained 256 KiB log table.
- **Tile painting.** Checked 21,078,016 pixels against be6c2ee2, including all 16-bit destination levels and blends around half steps. Eleven-run medians on random data fell from 73.75 to 16.62 ms for 20 log-scale 1,000 by 512 tiles and from 40.08 to 12.71 ms for 60 linear 512 by 256 voice tiles. Counting half-steps before rounding preserves the value immediately below 0.5.
- **Image export.** Compared 379,658,240 pixels against ce58f7c8 on 1 to 16,385 tiles, with gaps, nonzero starting indices and both scales. Used decoded fixtures and a simulated canvas that copies and clips the image. For 48 tiles, the median across nine runs fell from 120.12 to 29.84 ms. Direct painting of short tracks fixed an initial slowdown on eight sparse tiles (15.66 to 7.05 ms in the final comparison). At 16,384 by 512, level and RGBA staging buffers fell from 48 MiB to 2.93 MiB. This excludes the canvas itself, decoding and PNG encoding. Export now captures the palette and scales at the beginning of the operation.
- **Recorded coverage.** Compared 188 packed worker responses against 5c0c0b08, including disjoint intervals at column boundaries from 8 to 192 kHz. Reusing the column flags removes a 244,096-byte temporary on a 48 kHz five-second tile, or 292,096 bytes in voice view.
- **FFT alternatives.** Combining the first two real-input butterflies matched 671,328 floats but took 19.15 versus 18.93 ms for 300 mono columns at 48 kHz. Unrolling the second stage gave no consistent stereo or voice gain. Reordering the later loops slowed 200 columns from 12.68 to 16.75 ms. Kept the original loops.

## Visualiser and JSX

- **Contacts.** Compared position, velocity and spin for 262,144 bodies with 053c321a. All matched. Eleven-run medians for 65,536 bodies fell from 6.42 to 4.67 ms over the full area, 14.42 to 8.83 ms near contacts, 19.74 to 11.11 ms in dense layouts and 16.01 to 6.09 ms at zero angle.
- **Bars.** Matched 384,000 results against 88266991 across live, stored, legacy, silent, noisy, sweep, invalid and single-bin inputs. Eleven-run medians for 1,000 frames of 512 rows into 48 bars fell from 12.92 to 3.94 ms live, 3.10 to 2.47 ms stored and 0.73 to 0.69 ms legacy, excluding the FFT. Kept separate reads after a combined loop slowed legacy to 1.48 ms and stored to 3.91 ms.
- **JSX.** Compared normalized compiler output against 5d4525fc for 3,612 calls across 101 files. Four packed strings matched byte for byte. Explicit keys now follow spreads in seven places. Checked 4,680 production React trees with defined keys and 104,580 lyric-row outputs. An undefined key paired with a conflicting spread key differs between compilers, so keep those seven keys defined. An isolated install reproduced the exact plugin digest. The separate event build produced 34,493 bytes.

## Editing and artwork

- **Vocal lanes.** Matched 206,845 layouts against d7550965 on 615 drafts including reversed and repeated lines, missing or invalid times and different height limits. Eleven-run medians for 120 single-line edits on 500 lines of 12 words fell from 16.75 to 3.81 ms for ordered leads, 27.07 to 7.64 ms with backing, 31.32 to 10.17 ms for dense lines, 38.08 to 17.46 ms for shuffled lines and 84.08 to 31.32 ms for backing alone. After forced GC the cache added about 27 KiB per draft. Dropped copies of individual words to limit retained memory. A cold batch of 16 ordered drafts fell from 3.36 to 1.75 ms.
- **Timing assistance.** Matched 54,000 lookups against a1f63b51, including 33,546 hits. Peak typed storage for 39 slices fell from 2,667 to 772 bytes. Eleven-run medians for 750 lookups fell from 7.47 to 4.15 ms for full tiles, 7.33 to 3.91 ms for voice, 6.20 to 3.15 ms with gaps and 6.95 to 3.68 ms for mixed dimensions. Precomputing offsets alone took 4.68 ms for full tiles. Keeping all scores took 4.42 ms.
- **Player artwork.** All 15 path strings, four Vite SVG URLs and 107 rendered React trees matched aa93126c. The isolated install reproduced the workspace bundle byte for byte. The standalone event build remained 34,493 bytes.

## Timing previews and recording

- **Preview edits.** Matched 63,000 playback and viewport queries against fb99b16a across 10,500 moves and edge edits including detached neighbors, partial timings and changed drafts. Eleven-run medians for 240 edits and window queries fell from 34.57 to 4.17 ms for 500 ordered lines, 49.40 to 12.34 ms shuffled and 204.96 to 17.71 ms for 2,000 ordered lines.
- **Vocal index.** Matched 1,322,726 entries against 5a9324a7 including ties, invalid timestamps, backing vocals, reversed and shuffled lines. A bounded insertion sort slowed short reversed lists. Checking for adjacent swaps first kept larger rearrangements on the stable native sort. For 300 builds of a 500-line index, medians fell from 5.31 to 3.51 ms ordered, 11.77 to 5.04 ms with backing just before leads, and 26.02 to 25.16 ms shuffled. The 500-line ordered preview benchmark fell again from 4.14 to 2.54 ms.
- **End labels.** Matched 44,634 values and 720,810 timing boundaries against 77999850. For 300,000 lookups, medians fell from 3.50 to 1.28 ms for complete word timing, 6.55 to 1.22 ms for line timing and 23.26 to 1.24 ms for unfinished words. Excludes React rendering.
- **Capture.** Matched 21,386,536 converted samples, clipping flags and first-audible indices against 62e28c30 including every signed 24-bit half step, random Float32 bit patterns and silence. Eleven-run medians for 140 batches of 9,600 samples fell from 10.65 to 2.91 ms for unclipped signal, 16.76 to 4.15 ms for opening silence and 3.87 to 2.90 ms for clipped signal after reporting. This measures conversion and detection only.
- **Minifier.** Three more passes on the e4ca3a95 payload saved zero bytes. Kept the single pass.

## Recording and bundle experiments

- **Offset search.** Matched 4,520 results against 2d846e8f, including 2,423 matches found, with noise, sustained signals, unordered ranges, narrow windows, competing peaks and invalid samples. Nine-run medians for a noisy full-range search at 48 kHz fell from 3.72 to 1.97 ms for alignment and 1.93 to 1.30 ms on one side of a gap. At 96 kHz the same cases fell from 7.53 to 3.95 and 7.20 to 4.73 ms. An 85 ms probe at 48 kHz uses 5,824 bytes of filtered reference storage. Keeping all filtered samples cost about 180 kB. Using a second buffer for narrow searches slowed a four-frame range from 27 to 43 microseconds. Kept direct reads for short ranges and individual offsets.
- **Batch processing.** Compared samples, pending ranges, silence resets and diagnostic events after 11,830 inputs at seven sample rates, including 1,147 dropout detections. Against a68d110f, eleven-run medians for 240 stereo batches of 9,600 samples with a signal only at the end fell from 16.47 to 5.20 ms. Very quiet nonzero batches fell from 14.05 to 2.02 ms.
- **Silent buffers.** Repeated the same comparisons against 277ae702. For 80 batches at 48 kHz with signal in the first batch, median processing fell from 17.67 to 2.87 ms. Cumulative new buffer allocation fell from 121,305,600 to 14,278,520 bytes. The final buffer held 3,636,840 bytes versus 3,033,600 before. Doubling capacity retained 4,915,200 bytes. Growing by one third limited the spare memory. A separate 240-batch stress case with all zeros fell from 133.51 to 8.94 ms. Ordinary signal remained at 1.12 ms.
- **Rejected encodings.** ASCII85 and Base91 reduced raw size by 64,502 and 80,265 bytes before decoder cost, but added 4,936 and 2,187 bytes to Node gzip. Sharing common UI strings before minification inhibited constant folding. After minification, expanding 5,217 references reproduced the original payload exactly and sharing saved 30,164 bytes. Vite build time rose from 314 to 610 ms median across seven runs and Node module parsing from 28.79 to 29.62 ms across 31 runs. Removed the transform.

## Recording storage and playback

- **Packing.** Compared 480 tile writes against e454f99f across eight sample rates. Matched 157,383,000 bytes, ranges and change flags, plus conversions of all 65,536 signed 16-bit values. Eliminated a 288,000-byte staging array per full second of stereo PCM at 48 kHz. Eleven-run medians for 45 fresh tiles fell from 14.94 to 6.86 ms, two gaps from 11.70 to 8.07 ms and conflicting takes from 10.78 to 7.11 ms.
- **WAV assembly.** Matched 65,800,922 bytes and metadata for 96 cases against de6562a9 with complete and partial clips, nonzero offsets, gaps and mixed widths. Measured in Node with synthetic database results and simulated Opus output. Across 13 runs, median assembly of 120 seconds of 48 kHz stereo PCM including Blob construction fell from 13.82 to 6.79 ms. Median increase in array buffer bytes fell from 69,113,932 to 34,557,010. These figures exclude IndexedDB and codec costs.
- **Legacy click repair.** Compared 6,370 chunks across seven sample rates with 75703314. Matched 206,606,680 bytes including 2,490 chunks containing repairs. Thirteen-run medians for 15 seconds at 48 kHz and 24 bits fell from 30.14 to 2.59 ms for two tones, 32.22 to 5.82 ms for noise and 2.50 to 1.82 ms for silence. Frequent synthetic steps took about 8 ms on both paths. Explicitly resetting the limits when neither channel changed removed a slight slowdown on silence.
- **Sequential writes.** Compared 23,264 writes in 720 sessions with a63fb486 across six rates, including mixed offsets, repeated writes and conflict reports. Repeated the 480 single-tile cases. Thirteen-run medians for 60 seconds of 48 kHz PCM in reusable destination buffers fell from 14.79 to 6.77 ms in 128-frame blocks, 8.83 to 6.44 ms in 4,800-frame blocks and 8.48 to 6.33 ms for whole seconds.

## Drag previews and embedded assets

- **Vocal layout.** Compared 206,845 layouts with 98e0fd0f, including tied words, missing timings, repeated lines and reversed drafts. Eleven-run medians for 120 single-row edits in 500 lines of 12 words fell from 3.85 to 0.79 ms for solo leads, 7.41 to 5.15 ms with backing, 9.95 to 7.80 ms for dense lines, 17.20 to 16.81 ms shuffled and 31.40 to 27.94 ms for backing only. Filtering a second lead index slightly slowed shuffled edits.
- **Reading visibility.** Compared 31,500 decisions in three romanization modes with 77d03f32, including a new draft during the drag. Simulated the memo dependencies with the bundled edit functions. Across 11 runs with readings off and no authored readings, 240 edits plus visibility checks fell from 7.49 to 0.10 ms for 500 lines and 26.07 to 0.27 ms for 2,000. This excludes React rendering.
- **Assets.** Reassembling the shared CSS reproduced all 182 earlier entries. Compared 720 group orders before splitting gzip blocks by content. Keeping the same sliding window across blocks saved another 1,188 module bytes for grouped content and 1,004 for the reading table. Median group packing time over 21 runs was 10.66 ms versus 10.84 ms. Verified all 186 entries in Node, both worker sources, all 56,075 reading bytes and identical code outside the payloads against c8456213. An isolated install and build reproduced the entire 33ed84c0 module by SHA-256. The separate event build remained 34,493 bytes.

## Romanization imports

- **Alignment.** Compared edit distance and every boundary with b67c59d0 for 128,772 short binary pairs and 9,984 varied pairs up to 385 pattern letters. Also checked random score limits. Original tie order is diagonal, up, then left. The winner's trace uses two bits per cell with padding to 32 pattern rows. A 64 by 128 alignment needs 2,048 trace bytes versus 16,770 matrix bytes per candidate, excluding letter masks and scratch storage. The new path only constructs a trace for a winning candidate.
- **End to end.** Matched 27,593 generated words including repeated lines and changed syllable splits, plus 3,762 lines with punctuation, Unicode case expansion, astral characters and pairs of adjacent lines. Nine-run median import times from b67c59d0 to 090f7bb5 for 65 lines of 18 letters fell from 18.26 to 0.48 ms with exact matches and 18.65 to 1.02 ms with near matches. For 120 lines of 32 letters with near matches, the median fell from 171.78 to 5.01 ms. For 70 lines of 64 letters with unrelated text it fell from 215.29 to 7.36 ms. These runs exclude network requests and the initial romanization engine.
- **Repeated lines.** Against 8e619008, for 120 lines of 32 letters with 30 distinct lines, median time fell from 8.35 to 0.85 ms. Rebuilding the paired strings' offsets initially slowed unique drafts. Reusing single-line letter arrays and locating characters only for winners brought that case from 9.29 to 9.11 ms. A block-first loop for all lengths slowed 64-letter cases from 7.58 to 8.88 ms. Kept the column-first search for long patterns.
- **Offline table.** Raising the single-byte cutoff from 240 to 254 only saved 24 module bytes and limited the number of distinct readings. Kept the wider range.

## Submission review

- **Review alignment.** Compared 57,932 diff rows, 14,167 category totals and 15,088 word pairs against 4bd29584, plus 16,129 pairs of short binary sequences. Nine-run medians for combined line diffs and category counts on 360 retimed lines fell from 7.41 to 0.33 ms and for 1,000 lines with every eighth line replaced from 58.28 to 1.53 ms.
- **Review words.** Against 31a35fa3, matched 94,928 diff rows, 20,584 category totals and 24,822 alignment pairs. Matched 8,904 more inputs including empty words and literal separators. Another 96 previously threw when the joined texts matched but the second list was shorter. The new code compares timings only where a corresponding word exists. Manual string concatenation slowed several cases. Comparing words directly reduced the median over 23 runs of 1,000 independently cloned lines from 0.87 to 0.39 ms for retiming, 1.09 to 0.87 ms for singer changes and 0.90 to 0.72 ms for syllable changes.
- **Sync comparison.** Matched 100,153 rows including 57,345 matched lines against 030035d6, plus ten skipped complete Apple retimes across 3,560 generated comparisons. Seventeen-run medians for 500 lines of 12 timed parts fell from 1.40 to 0.34 ms unchanged and 1.43 to 0.69 ms with singer changes. Reusing group arrays slowed unchanged drafts. Instead, matching syllable text bypasses grouping. For 1,200 lines, seven-run median retained heap per comparison across 12 results after forced GC fell from 489,901 to 125,965 bytes unchanged and 672,301 to 490,753 bytes with a highlighted word in every row. Measurements exclude XML parsing and rendering.
- **Clean build.** At 0505eff7 a clean npm install added 19 packages, 825 files and 69,781,418 bytes. The vendor directory contained 31 files totaling 408,385 bytes. The production SHA-256 matched the working build. The event build stayed at 34,493 bytes. Across 21 alternating runs of Node SourceTextModule construction, median parse time fell from 43.12 ms for the master archive to 30.32 ms. Complete archived modules including notices went from 3,883,072 to 2,612,279 bytes and Node gzip from 1,622,209 to 1,346,682 bytes. The archived master differs slightly from the original local baseline due to checkout line endings.

## Experimental word sync

- **Word splitting.** Vite builds against 58775768 matched 25,200 splits and 18,072 converted lines with and without Intl.Segmenter. Included mixed scripts, punctuation, multiline phrases, extra commas, nonfinite starts, transliterations and Apple word repairs. The first tokenizer alone gave inconsistent Korean timings. Reusing splits within a conversion brought segmenter calls from 899 to 180 on 180 distinct single-token Japanese, Korean or Chinese lines, and to 45 for 45 Japanese lines repeated four times. The cache expires when conversion returns.
- **Timing.** After 1f016f5d the 21-run median for 180 distinct static lines with simulated audio analysis fell from 2.82 to 0.71 ms for Latin, 5.53 to 1.13 ms for Japanese, 9.43 to 1.98 ms for Korean and 4.84 to 1.00 ms for Chinese. Mixed scripts with punctuation and transliterations took 5.73 ms versus 12.99 ms. Repairing 180 Apple spans of Latin text took 0.17 versus 0.66 ms. All these comparisons use 58775768 as baseline.
- **Boundary search.** Matched 96,000 queries against 11699dfc, including gaps and duplicate ends. Restricting the search by the maximum possible score improvement and reusing the current segment index cost 28 bytes. In 15 alternating runs of 5,000 queries, one-second windows took 5.18 versus 9.55 ms, three-second windows 8.40 versus 26.23 ms and 12-second windows 8.62 versus 91.43 ms. These are isolated Node measurements.

## Replay conversion and coverage

- **Decode buffers.** Simulated decoder callbacks matched 70,139,796 PCM bytes across 130 variable-length cases against d9ca5773, including empty and clipped outputs. For 50 packets of 960 frames, scratch allocations fell from 50 arrays totaling 192,000 bytes to one 3,840-byte plane. A 19-run median of 50 tiles took 24.56 versus 28.19 ms. Actual WebCodecs decoding remains unmeasured.
- **Timeline.** Against f20a3f62, matched 194,910 timing tiles across 3,000 layouts and 271,504 selected tiles across 2,500 mixes of raw and compressed recordings. Over 21 runs, 250 passes over 360 contiguous tiles fell from 4.44 to 0.98 ms, fragmented ones from 9.09 to 3.61 ms and shuffled ones from 14.39 to 10.86 ms. This excludes IndexedDB reads.
- **Resampling.** Matched 103,981,592 bytes from 8,500 packets against 9b03abf0 across ten sample rates, positive and negative offsets, small integers, noise and tones. Interpolating every frame slowed simple integer ratios. Copying exact samples directly recovered the loss. Across 21 runs with ten seconds of 44.1 kHz input converted to 48 kHz, noise fell from 11.13 to 4.03 ms and tones from 4.53 to 4.09 ms. Halving 96 kHz noise took 2.21 versus 4.28 ms. Direct mono writes matched 5,783,005 samples and cut the median for 100 packets from 1.49 to 0.61 ms in 27 runs.
- **Clean build.** At c191e38f a fresh install of 19 packages produced the same SHA-256 as the working build. Event effects stayed at 34,493 bytes. Including notices, gzip was 1,346,789 bytes versus 1,622,209 for the archived master. In 21 alternating runs the median Node SourceTextModule construction time fell from 43.56 to 30.50 ms. This measures parsing only.

## Romanization worker

- **Transport.** Used two Node worker threads with the local pinned gzip asset, the actual WASM engine and simulated fetch. Against 5137d8b7, passing the engine's JSON strings through the worker boundary instead of cloning timed word objects reduced the median for 140 distinct Japanese lines from 6.97 to 5.51 ms in 19 runs. Caller JSON parsing costs time. Measuring the handler alone missed the old deserialization cost. A separate MessageChannel replay included synchronous message receipt, dispatch preparation and the handler, with median 1.12 versus 0.73 ms over 29 runs. Neither measurement covers Spotify scheduling or network startup.
- **Repeated readings.** Matched 18,614 lines and 171,938 words including mixed scripts, supplied readings, alternate splits, fractional timestamps, malformed metadata and offline fallback. The engine still sees every distinct text and split when it chooses readers for a song. For 140 timed Japanese lines with 35 distinct texts the serialized request fell from 103,141 to 25,060 bytes. Nineteen-run medians against 5137d8b7 fell from 6.75 to 1.68 ms for that case, 7.10 to 5.47 ms for distinct texts, 3.11 to 0.70 ms for repeated Korean lines and 3.57 to 0.80 ms for repeated Chinese lines. These timings exclude engine startup.

## Editor voice and language detection

- **Voice colors.** Against cc1948bb, matched 70,896 rows through changes to timings, singer assignments, sections, color preferences and suggestions. A Vite build with simulated memo dependencies and no network effects measured 80 edits on 500 lines. Reusing color inputs alone reduced the duet median over 13 runs from 25.12 to 1.77 ms, but changing headings took 23.87 versus 22.92 ms. Resolving repeated headings once per palette brought the latter case to 15.31 versus 23.27 ms in a fresh comparison. The final duet timing case took 1.95 versus 27.93 ms. Separately matched 25,000 name inputs and 150,640 row colors including mixed separators, groups and overrides. No React paint times included.
- **Japanese detection.** Matched 85,010 updated row values against 64c9736e including split readings, untimed words and revisions changing which scripts are present. Preallocating the row and span arrays slowed every workload. Kept push and collected kana presence during the existing per-row pass. Over 41 runs of 125 single-line edits in 500 lines, median time to compute timing and language state fell from 11.32 to 4.69 ms for Latin, 13.07 to 4.65 ms for Han and 11.29 to 4.64 ms for kana in the final row. With kana in the first row the median fell from 5.04 to 4.49 ms and mixed content was close at 5.88 versus 5.83 ms.

## Spectrogram labels and timestamps

- **Visible windows.** Compared 725,936 rendered label and line records against bd0df9be across six layouts. Ignored the unused copy of the per-line lane lookup reference. Fetching visible indices in document order and assigning only the fields used by each word reduced median preparation time for 1,000 viewports from 6.19 to 3.49 ms solo, 69.45 to 3.97 ms with overlaps, 257.83 to 12.88 ms for dense words and 1.18 to 0.21 ms for selected lines. Each viewport spans 14.5 seconds of a 500-line draft. Medians cover 15 runs after five warmups.
- **Editor timestamps.** At b9d3e572, 450,030 values matched 5d8faba0, including rounding boundaries and nonfinite numbers. Prefixing short values reduced the median time for 150,010 timestamps from 11.80 to 9.94 ms on a wide range, 8.75 to 6.95 ms on a playback clock and 9.04 to 7.33 ms on random song positions. Precomputed lookup tables did not justify their extra storage.
- **React elements.** Built the word markup with production React 19.3.1 and simulated keyed memo reuse in Node. Compared 92,933 label trees and 595,911 editor action calls against 5d8faba0. Caching individual words made full redraws expensive (zoom 9.43 to 18.41 ms). Grouping by line and caching one hover title per live source object brought zoom to 7.32 versus 7.93 ms for the original, seeking to 7.22 versus 8.07, cursor changes to 1.04 versus 7.60, mixed edits to 1.98 versus 7.74 and scrolling to 1.86 versus 8.01. Each median covers 15 runs of 170 frames. Scrolling rebuilt 2,256 of 18,413 word trees. These figures exclude reconciliation, DOM layout and painting. The timestamp and component changes together cost 1,128 bytes.

## Fonts and word filters

- **Horizontal metrics.** The six smaller Inter files saved 1,184 WOFF2 bytes and 1,580 module bytes. All decoded tables were identical, with 4,740 FreeType width and raster comparisons at 12, 28 and 90 px. Loading all six files took 3.38 vs 3.40 ms median over 51 alternating trials. From ead087b4, use fontTools 4.69.1 with Brotli 1.2.0, open each variable font using `TTFont(path, recalcTimestamp=False)`, add `hmtx` to `font.flavorData.transformedTables` and save. For Inter Vietnamese, recompress the resulting stream in font mode at quality 11 and window 14 with updated header lengths and four-byte padding. Keep only smaller files. Further kerning table partitioning on Metropolis 400 and speed-optimized variation delta coding on the variable fonts made the files larger.
- **Prefix dictionaries.** All 2,001 spellings and 1,988 emoji names matched 01584624, including suggestion order across 12,502 emoji prefixes of at least two characters. The regional indicator shortcut applies only when the suffix reproduces the exact original pair. Keeping two levels of keys avoids slicing each repeated prefix and saves an additional 510 bytes compared with numeric IDs. Across 31 trials of 35,000 warm lookups, the spelling median fell from 2.08 to 1.01 ms and emoji from 2.05 to 1.04 ms. Unpacking all groups costs about 0.05 ms more per dictionary. For 100 first lookups in separate instances, spelling rose from 0.128 to 0.154 ms and emoji from 0.222 to 0.263 ms.
- **Gibberish.** Matched 101,392 generated inputs and 6,000 transformed rows covering syllables, words and joined lines. In 15 alternating trials over ten 50-line drafts with fresh dictionaries, median word processing fell from 4.79 to 4.51 ms for known words, 1.41 to 0.72 ms for a repeated vocabulary, 11.92 to 8.01 ms for mixed punctuation and accents and 16.34 to 8.30 ms for generated compounds. With a warm dictionary the mixed case fell from 8.29 to 3.78 ms and the compounds from 12.86 to 4.30 ms. Testing each individual regex before replacing was slower than checking a group and applying ordered substitutions only on a match.
- **Clean build.** At c413b52b an isolated install of 19 packages reproduced the working module SHA-256. The event build stayed at 34,493 bytes. Node gzip of the full module including notices fell from 1,622,209 bytes for archived master to 1,344,373. With explicit garbage collection before each sample, median SourceTextModule construction across 21 alternating runs fell from 42.79 to 30.23 ms.

## Playlist order and saved recordings

- **Playlist sorts.** Vite builds compared with 84161f44 matched 25,000 Unicode IDs (including unpaired surrogates), 1,720,864 rows across 2,400 playlists and 28,800 order checks, including 11,833 changes. In 25 alternating trials totaling 20,000 tracks per sample, shuffle medians for playlists of 80, 1,000 and 10,000 tracks fell from 2.37 to 0.75, 3.44 to 0.84 and 4.39 to 1.54 ms. With supplied recording scores and one subsequent order check the same sizes fell from 1.10 to 0.35, 1.71 to 0.49 and 2.00 to 0.90 ms. Excludes requests and recording lookup. Grouping identical scores into buckets won for large low-cardinality inputs but lost on smaller playlists. Ranking numeric scores with their original positions works for both sorts.
- **Saved items.** Compared with e4fe779c over 133,809 rows. Filtering, selection, metadata request batches and status matched for all seven sorts, local tracks, duplicate playlist tracks, unavailable metadata, missing dates, sizes and coverage. The shared numeric sorter also matched reference order over 535,153 rows and 2,500 movement checks with large, fractional and missing values, sparse arrays and ties. Invalid numbers retained the previous movement behavior.
- **List costs.** Vite in Node with memo dependencies simulated, 17 alternating trials of 2,000 entries including the first render. Median time in ms fell from 0.46 to 0.28 on first load, 22.53 to 3.63 over 14 search prefixes, 5.38 to 1.96 for 12 sort changes and 1.90 to 0.64 for 24 page limits. For 20 metadata batches of 50, browsing fell from 9.63 to 1.54, searching from 29.65 to 5.89 and coverage sorting from 10.38 to 3.95. Cached search text and row details live for the life of their entries and playlist index. A comparison sort with the caches still took 8.56 ms for coverage. Excludes React rendering, map construction and I/O.

## Playlist refresh and companion entry points

- **Contributions.** Vite builds compared with 39451dcd matched 58,619 resulting tracks across 960 refreshes including all playlist types and orders, exclusions, ties, invalid dates and saved preferences. The number of submitted track lookups fell from 53,988 to 38,155. In 19 alternating trials with 2,000 song IDs, combined playlist medians for newest and artist order fell from 4.10 to 1.09 and 2.77 to 1.54 ms. Title and play count differed by less than 0.02 ms. With 6,000 submissions, newest fell from 19.92 to 4.16 ms. Network, storage and account reads were simulated.
- **Listeners.** Matched 48 registration and removal actions from 24 individual listeners. Saved 1,556 module bytes with no speed claim. Combining grouped cleanups saved another 2,423 bytes but added closures and increased Node EventTarget setup and teardown from 3.05 to 3.38 ms for 450 cycles of 70 listeners. Replaying groups with separate add and remove functions took 3.40 ms. Kept the individual helper only.
- **Companion.** The standalone Beat Saber module went from 126,157 bytes at d918ba15 to 105,406 without release UI, 81,402 with just the catalogue, and 79,611 without the unused audio export worker. Node gzip dropped from 55,360 to 29,796 bytes. The main plugin grew 126 bytes and Vite gzip rose 0.79 kB across these three changes. In Vite builds, 54 terms storage observations matched, including denied access, and the standalone entry points matched for 16,863 synthetic timed lines from 128 mock Spotify responses plus four unaccepted decisions.
- **Host and downloads.** Both SpotiKit and Spicetify paths matched across 2,184 catalogue results and 1,032 simulated requests including album pagination, native fallback, duplicate URIs, invalid IDs and cache hits. Spreading catalogue methods into the full host increased median creation time from 5.83 to 13.97 ms per 2,500 instances. Listing methods explicitly restored the original order and took 6.07 vs 6.09 ms across 25 alternating trials. Compared filenames, blob sizes and types, document choice and revocation delays for 900 simulated downloads. Failed clicks now also schedule URL cleanup.

## Editing across multiple lines

- **Word placement.** Compared Vite builds with 992a52ef in Node. Matched all 20,800 generated operations on frozen inputs, covering 1,459,888 resulting units, punctuation, case, sections, empty lines, repeated selections and invalid gaps. Selecting 150,000 units on one line caused RangeError in both move and split. Both now preserve the original timing sequence and produce a line of 150,000 units.
- **Selection size.** Medians of 15 alternating trials with five edits each on a 500-line, 7,000-unit draft. For 4,645 words and 3,652 gaps, moving words fell from 47.04 to 3.48 ms, breaking onto a fresh line from 46.60 to 3.38 ms, removing gaps from 7.47 to 1.05 ms and deleting the combined selection from 9.95 to 2.95 ms. With two selected words, moving fell from 1.27 to 0.64 ms and breaking from 1.00 to 0.58 ms. Breaking kept 499 line references instead of zero. Moving a single whole word stayed at 0.048 ms. Excludes rendering and undo history.
- **Clean build.** Verified a matching SHA-256 after a fresh install at 97f9cdc2. The event build remained 34,493 bytes. Node gzip including notices was 1,345,032 bytes vs 1,622,209 on archived master. In 21 alternating samples, median Node SourceTextModule construction fell from 42.11 to 29.80 ms.

## Smaller and faster offline readings

- **Dictionary.** Compared with 57e7eca9 in Vite builds. The encoded asset fell from 46,292 to 41,860 bytes and inflated data from 56,075 to 52,611 bytes. Reusing up to seven leading characters per script page beat transposing the strings and splitting their characters into columns. The reader now decodes each page on its first use in one pass. Separating common and extended indices allowed the 255 readings that occur only once to use a single marker each.
- **Correctness.** All 287,144 comparisons matched. Each BMP code unit was used alone and in three combinations with Han, Latin letters, digits and punctuation, plus 25,000 generated strings including unpaired surrogates. The build checks the alphabet of the dense Han table before the runtime skips punctuation checks. Cached Unicode classifications use 256 bytes per touched page outside ASCII, dense Han and Hangul, plus array overhead.
- **Medians.** In 31 alternating trials with the table already inflated, constructing 100 readers took 6.64 vs 7.02 ms. Ten setups using all pages took 2.18 vs 2.38 ms. Splitting on nulls and then recovering prefixes took 3.04 vs 2.46 ms in the first experiment. With 2,000 warm 24-character strings, Han fell from 1.51 to 0.57 ms, kana with Han from 2.09 to 0.82 ms, Hangul from 1.25 to 1.00 ms and a mix of scripts from 2.17 to 1.07 ms. Caching whole Hangul syllables ran faster but could retain 11,172 strings. Kept the smaller cache of up to 399 prefixes. These figures cover only the offline fallback.

## Creator previews and TTML

- **Timing.** Compared Vite builds with 892da0d7. Matched preview values, serialized field order, reading text, spans and timing across 13,296 lines with 118,702 units. Also matched 100,000 reading and piece comparisons with blank parts, Unicode, incomplete timings, fractions, invalid starts and nonfinite values. The original algorithm accepts only the increasing prefix of tapped starts. Preserved this behavior after the first invalid tap.
- **Preview.** Medians of 19 alternating Node trials building six previews of 250 lines with 12 units each. Unsplit readings took 3.15 vs 7.19 ms, split readings 5.78 vs 9.59, mixed 4.60 vs 7.92, line timing 2.89 vs 3.68 and plain words 2.37 vs 2.69. Includes reading the line text. Excludes React rendering.
- **TTML.** Matched paragraph grouping and 12,335,190 bytes of timed and untimed output for 22,312 generated lines containing 201,758 units. Includes changes in direction, singer overrides, metadata, markup, missing boundaries and empty drafts. In 19 alternating trials with two complete exports per sample, plain words fell from 3.18 to 2.34 ms, single readings from 4.72 to 2.74, split from 7.40 to 4.86 and mixed from 5.79 to 3.65. Mixed readings with XML escapes and several scripts fell from 6.73 to 4.77 ms. Untimed exports stayed within 0.03 ms across eight exports.

## Text direction and SVG setup

- **Direction.** Compared 6,729,675 results with 74dceb27. Included every code point alone and between opposing scripts under all three direction settings, then 15,000 mixed strings with surrogate fragments, punctuation and cache collisions. The 1 KiB cache allocates only after a direction candidate appears. In 25 alternating samples of 3,000 strings of 48 characters, Arabic fell from 4.66 to 0.37 ms, Hebrew from 4.42 to 0.37 ms, mixed from 4.08 to 0.93 ms, Adlam from 5.40 to 0.50 ms and explicit RTL Arabic from 4.57 to 0.07 ms. English and Japanese were within 0.01 ms. A Map and separate pages were slower for common scripts.
- **Icons.** Vite builds against f0ea7d7c with production React matched all 1,224 SVG trees for 153 exports across eight prop sets. Packed 397 plain paths directly, cutting inflated icon JSON from 27,929 to 21,974 bytes. In 19 alternating trials, 100 parses with key enumeration fell from 10.18 to 5.81 ms. Initializing 15,100 icon components fell from 2.07 to 0.93 ms. For 15,300 renders, default props took 4.68 vs 4.75 ms. Fixed stroke props took 4.93 vs 9.99 ms after also caching their elements on first use. Packing alone raised the fixed stroke cost to 12.73 ms in the first pass. An extra array for aliases increased compressed size with little effect on setup.

## Embedded text and images

- The build assigns stable numeric indices to imports. All 35 imported assets and 151 icon entries matched a production build of a398819b. Restoring the former lookup expressions and substituting a common marker for the one changed payload produced identical JavaScript. The other three compressed payloads matched byte for byte.
- A fresh install and build reproduced the complete 2,606,770-byte file. The seasonal build also compiled, from 34,493 to 34,456 compressed bytes. Node JSON parsing took 0.485 and 0.443 ms per call respectively in the two plugin builds (37 alternating samples of 15 parses). This is an isolated decoder measurement.
- Rejected a 512-term CSS dictionary. Its base64 payload saved 6,292 bytes before decoder code, but the median unpack time grew from 1.456 ms to 2.716 ms with pattern replacement and 2.472 ms with a manual scan. Keeping native JSON decoding also avoids a second expansion pass.

## Creator timing taps

- Compared 11 input and navigation operations on 4,700 frozen synthetic drafts with skipped lines, different voices, incomplete timing, out-of-order taps and reading splits. All 51,700 values and cursor reuse decisions matched 42d983d6. A 150,000-unit line that exceeded the previous argument limit kept the current cursor. An invalid clear request now returns the untouched draft.
- On a 750-line draft with 12 units per line, 30,000 cursor lookups fell from 11.65 to 3.27 ms on the current line and 14.68 to 4.97 ms for earlier taps. For 3,000 individual edits, start fell from 13.86 to 0.79 ms, end from 14.32 to 0.97 ms and advance from 28.80 to 1.14 ms (4e88512d). Copying arrays directly helped most. Reusing the first copy for the second word brought advance down further from 2.71 ms at 608c17de.
- For 200 predicted starts at varying positions, medians fell from 10.71 to 6.50 ms with repeated singer lists, 10.10 to 6.95 ms with different lists, 9.80 to 6.22 ms without lists and 19.66 to 14.45 ms with alternating unit singers (68ffc976). All timings are local Node medians over 21 alternating samples from minified Vite builds. They exclude UI rendering. The final tradeoff for this pass is 184 extra bytes.

## Importing lyrics into the creator

- Minified builds of the model before and after the change matched on 17,914 operations, including parsing, restoring generated backing vocals, preserving edited timings and splitting brackets. An additional 66,000 reading assignments covering 957,874 pieces matched the earlier search, including invalid assignments. These comparisons used generated inputs, the actual source-order helper and no browser storage.
- On 1,500 pairs of distinct lead and backing lines, restoration went from 27.90 to 1.61 ms. With 600 identical lead texts it went from 5.54 to 2.80 ms. The lead search still depends on how many lines have the same normalized text. On a 1,200-line source without generated vocals, skipping the indexes reduced 0.112 ms to 0.008 ms.
- The first start-only index regressed from 4.43 to 13.35 ms when 500 backing vocals started together. Indexing exact start, end and normalized text and rejecting ambiguous matches brought that case to 0.31 ms against 3.05 ms in the paired run. Identical texts at the same time took 0.17 ms against 3.37 ms.
- For 500 ten-word lines, import took 0.509 vs 0.476 ms without readings and 1.447 vs 0.823 ms with two pieces per word. The 3,500-word stress line fell from 25.01 to 0.50 ms. The punctuation and bracket fixtures also improved. Times are Node medians of 17 alternating samples against 4d4f0e8f. The import pass added 524 bytes. The clean install reproduced the plugin byte for byte, and the seasonal build remained 34,456 compressed bytes.

## Settings and unread badges

- Compared the registry and storage behavior with 6917a069. All 120 registrations, 206 lookup keys and 2,520 simulated transitions matched, including channel changes, category visits, dismissals and expiry. For 15,450 submenu lookups the median fell from 25.70 to 0.13 ms. Initializing 500 times took 4.74 vs 6.06 ms. Keeping all 120 entry pairs in memory was faster in that batch but startup ordinarily runs once. Kept the key list alone.
- Compared 16,800 production React row trees with simulated context plus 25,000 search results. For 24,000 row preparations, no query took 6.45 vs 13.34 ms, two matching terms took 9.52 vs 16.39 ms and a missing term took 2.49 vs 6.69 ms. These calls exclude React reconciliation. The matcher caches only the most recent query and folds each field at most once per call.
- Compared visible sections, badge ordering, restored rows and click action payloads over 950 generated panel states against 8b761326. On 300 preparations, a single tab fell from 5.93 to 0.46 ms without badges and from 5.95 to 1.59 ms with unread badges. Search across tabs fell from 5.26 to 3.45 ms. Restoring hidden settings fell from 5.58 to 2.68 ms. The paired benchmark isolates row preparation with generated elements and excludes the cost of creating the initial list of settings. Row and panel medians used 19 alternating samples.

## Space Gravity scene

- Separated the stage and animation loop from React. A Vite build replayed identical random inputs and simulated DOM measurements against 5a6e298e. All 4,128 frame snapshots matched, including body states, transform writes, reveal state, baseline counts, SVG paths and styles. The runs cover resizes, delayed observations, removal, reattachment, motion changes, seeks and window movement. They exclude browser layout, React reconciliation and GPU time.
- For 18 words, 3,000 stationary frames fell from 17.19 to 1.13 ms and 1,000 moving frames from 9.19 to 7.76 ms. With 50 words the corresponding batches of 3,000 and 500 frames fell from 44.30 to 2.54 ms and 15.10 to 13.51 ms. For 600 frames with SVG links, 18 stationary words took 9.67 vs 6.27 ms. Moving links remained near 28 ms. Link animation still runs on every eligible frame.
- Across 21,600 seeded placements, including dense stages, obstacles, artwork and rotated neighbors, final positions and motion matched 8b08c68c. Reusing a trial object helped. Reusing the word itself and replaying the best blocked position took less space. For 550 batches of 50 stationary words the median fell from 15.63 to 4.95 ms. For 500 batches of 18 moving words it fell from 4.93 to 3.40 ms. The dense case stayed around 68 ms.
- Row wrapping matched 10,000 layouts against dec44b59. For 5,000 wraps the median fell from 3.54 to 1.87 ms. Timings use 13 alternating sample pairs after four warmups. The combined pass adds 180 bytes.

## Animation math and SVG output

- Reused each trail's six segment lengths and point buffers. A repeated 4,096-frame trace matched the original paths and knot states, including partial paths and jumps. At a4463f32, 3,500 complete paths fell from 13.81 to 10.73 ms and partial paths from 11.87 to 8.09 ms against bd25e12b. This retains small buffers for the life of each moving trail.
- Shared underdamped spring coefficients per channel, with one entry per channel regardless of song length. All 150,528 generated state comparisons matched a4463f32. Over 160,000 syllable updates with varying frame intervals, 80 active syllables fell from 11.69 to 6.22 ms on default tuning, 14.61 to 7.16 ms on Bouncy and 13.62 to 10.44 ms with mixed settling. Two active syllables took 12.17 vs 10.01 ms. A single active syllable with constantly changing intervals took 12.47 vs 13.80 ms, an extra 8 ns per update. Idle cost stayed near 3.3 ms. Keeping the square root separately or moving cache checks to the caller did not help.
- Compared 3,300,055 numeric strings at one to five decimal places with native toFixed, including adjacent floats around midpoints, both signs, zero, infinities and NaN. Large values and ambiguous midpoint products still use native formatting. For 60,000 coordinates, the median fell from 3.64 to 1.81 ms. The four-decimal scale batch fell from 3.60 to 2.18 ms. 3,500 complete paths fell from 10.35 to 6.65 ms vs af6dd450.
- Replayed the 4,128 scene snapshots against 5a6e298e with all changes together. For 600 linked frames with 18 words, stationary scenes fell from 9.26 to 4.38 ms and moving ones from 28.63 to 17.26 ms. These are local minified Node benchmarks with 13 sample pairs for motion and 11 for formatting after warmup. A clean install reproduced the final 2,606,800 bytes and the seasonal build remained 34,456 bytes compressed.

## Embedded compression and script pages

- Grouped SVG URLs separately from JSON path data and used zlib memory level 9 at build time. Expanding all 36 slots in the old and new modules reproduced the same JavaScript. The three other inflated payloads matched byte for byte. Further splits tied to individual stylesheets gave no consistent gain.
- The offline table now uses each entry's first byte for a letter or a prefix length. A page header stores its length and the build selects the largest direct range that fits the repeated Han terms. The asset fell from 41,772 to 41,148 base64 bytes and from 52,611 to 43,883 inflated bytes. The complete reader matched 287,144 inputs against 78025bf9. A further 339,968 synthetic lookups covered up to 10,000 repeated terms and page markers.
- A Latin-1 text decoder slowed 100 setups from 6.55 to 8.27 ms. Keeping numeric offsets into a single byte buffer brought the final comparison to 6.64 vs 5.62 ms. Preparing and accessing every page 14 times took 3.13 vs 2.17 ms. Warm lookups stayed similar. Timings use 19 alternating sample pairs after warmup.
- Before page access, median retained array buffer and heap deltas per reader were 41,984 and 52,402 bytes before, 59,410 and 22,120 after. With every page loaded the first version retained 17,425 additional buffer bytes. Releasing the packed data at the last decode kept buffers at 52,224 bytes in both builds, with heap deltas within 16 bytes. These are local Node estimates over nine batches of 50 retained readers with forced collection. The clean install reproduced the module and seasonal build.

## Reading and syllable edits

- **Reading edits.** Isolated the split dialog's operations in reading-edits.ts. Reuse the count until the draft or cursor changes. All 12,000 generated comparisons against ea486a41 matched, including original case, Unicode expansion and taps. Over 13 alternating Vite and Node trials on 600 lines of 10 units with 10% matches, median time for 30 counts fell from 5.16 to 3.07 ms, 30 split operations from 14.50 to 4.66 ms and 3,000 individual edits from 4.67 to 0.82 ms. Regex removal slowed counting when every reading matched. Literal replacement with a separator check improved that case from 8.94 to 7.32 ms. These numbers exclude React.
- **Timing anchors.** Moved manual splitting and merging to unit-splits.ts. Matched 15,000 operations against ec15f0ee. With eight joined units containing two reading pieces each, 131 merges on a 600-line draft took 1.08 vs 0.14 ms. Six merges of 128 units on 20 lines took 3.19 vs 0.07 ms. Writing pieces directly to the target array then reduced 40 bulk splits of 4,800 matching units from 65.56 to 12.17 ms. Repeated the 15,000 comparisons against 55258003 including serialized property order.
- **Character offsets.** Matched 112,000 generated comparisons against 749135de across dictionary rules, learned offsets, punctuation, surrogate pairs, repeated sounds and invalid offsets. With 30,000 ten-character strings and four cuts, median time fell from 14.44 to 3.82 ms for BMP text and 14.47 to 8.92 ms for mixed text. With 20,000 suggestions against a generated dictionary, 18.54 fell to 13.04 ms. Kept these changes for editing speed at an aggregate cost of 303 bundle bytes and 0.06 kB in Vite gzip.

## Draft timing and segmentation

- **Matching edits.** In draft-timings.ts, compare unchanged units before generating normalized keys. Reserve exact positions on aligned edits, use the identical prefix in both modes, and pop repeated occurrences in original order. Matched 6,400 generated operations against 16bf4aae including draft JSON. Across 15 passes on 600 lines of ten units, median aligned editing fell from 6.42 to 1.99 ms, appending three lines with an edit in the middle from 7.99 to 4.79 ms, import from 10.37 to 6.32 ms and reversed import from 10.23 to 8.80 ms. Six complete text parses with prior timings fell from 5.29 to 3.45 ms. Discarded an indexed duplicate chain that slowed imports and kept the original join for draft text.
- **Automatic splitting.** In automatic-splits.ts, copy lines only after a split and skip single-unit grouping. All 6,300 generated comparisons matched 8d7efada. For 3,000 units, five passes fell from 9.35 to 8.02 ms mixed, 6.37 to 4.60 ms with learned cuts and 1.11 to 0.16 ms with readings. Thirty Japanese split passes on single kana fell from 243.98 to 0.50 ms. Four mixed-script passes fell from 49.10 to 22.28 ms.
- **Graphemes.** Keep Intl.Segmenter for complex clusters. Compared all 65,536 UTF-16 units in context plus 12,000 generated sequences for both letters and symbol split results against 6f734124. All matched. With forced collection before each sample, 8,000 letter splits fell from 21.81 to 0.85 ms for accented Latin, 22.02 to 1.03 ms for Greek and 20.09 to 0.95 ms for Cyrillic. ASCII stayed at 0.24 ms. Splitting kana into pieces took 20.73 vs 2.66 ms, Hangul 16.13 vs 1.42 ms and Han 14.31 vs 1.73 ms. An intermediate array slowed complex input in initial trials. Kept streaming for the fallback, which took 9.60 vs 6.79 ms over mixed inputs. These local Vite and Node medians used 13 trial pairs, 29 for the mixed fallback. ICU measurements varied with garbage collection.
- **Build.** A clean dependency install reproduced the entire 2,607,074-byte plugin. Reusing the new helper in the separate seasonal bundle added 141 compressed bytes, so reverted that part and confirmed 34,456 bytes. The deployed seasonal asset is unchanged.

## Creator controls and playbar

- **Clipboard.** Moved line copy and paste into line-clipboard.ts. Sharing shortcut handling reduced the active clipboard listeners from seven to five. Matched 27,600 simulated Windows and Mac events against fef7e4ae, including repeated keys, release, native paste, fallback, focus loss and cleanup. Median time for 100,000 unrelated keydowns on a Node EventTarget fell from 8.70 to 6.14 ms over 25 alternating sample pairs after warmup.
- **Playbar.** Compared 23 selector values and 32 generated lookup cases with f8845f91. With both slots mounted, replayed 30,000 synthetic mutation batches against 5529e2fe. Of these, 27,049 changed only text. Slot choices matched, including control replacements. Selector calls including closest fell from 107,201 to 10,495 and state setter calls from 30,308 to 597. These are operation counts on a simplified DOM, not React render counts.
- **Spectrogram.** Matched toolbar content and click behavior in 2,000 generated states against 18ba19ea. For 10,000 builds of the nine shortcut buttons using production React, median element creation time fell from 13.58 to 12.13 ms over 19 alternating sample pairs after four warmups. This excludes reconciliation and layout. Together these changes saved 1,779 module bytes and increased the Vite gzip estimate by 0.24 kB.

## Playback and Creator alignment

Local minified Vite and Node medians after four warmups. Together these changes cost 1,041 plugin bytes. The clean install reproduced the plugin exactly and the seasonal build stayed at 34,456 bytes compressed.

- **Split repair.** Process words in order and append corrected units instead of splicing the rest of a line after every merge. All 10,000 draft comparisons matched 6bab3524, including retained references. In 21 alternating sample pairs, 20 passes of 3,600 units took 8.53 vs 7.99 ms mixed, 15.73 vs 14.48 ms with cuts to move, 11.05 vs 9.35 ms with aligned splits and 0.31 vs 0.19 ms with no joins. Three passes on one line of 12,000 units with 4,000 merges took 5.40 vs 3.75 ms.
- **Alignment.** Reuse the previous match position for ordered cuts, keeping full search for malformed or unordered input. Matched 110,000 comparisons against 4e207051, including ties and duplicate cuts. Over 13 sample pairs, 24,000 three-beat nearest searches fell from 4.61 to 1.46 ms and refinements from 15.06 to 11.18 ms. The exact match case took 1.80 vs 1.91 ms for 40,000 searches. A Set slowed 6,000 16-beat subset lookups from 2.48 to 5.27 ms. A moving index instead took 2.42 vs 1.65 ms. Subdividing 200 beats with 599 cuts 90 times fell from 63.56 to 3.10 ms.
- **Grouping.** Moved whitespace checks and word grouping into word-groups.ts. Matched 15,000 inputs against 54ce39c4. Slicing groups slowed single words, so kept indexed appends. In 13 sample pairs over 16,000 rows with 24 units each, individual words fell from 5.93 to 5.58 ms and mixed whitespace from 10.49 to 9.40 ms.
- **Playback.** Split out playback-splits.ts, build output only on changes, cache full cuts without surrounding whitespace for the current song and calculate timings per occurrence. Matched 11,000 generated lyric inputs against aadcb208, including unchanged line and word references. Across 15 sample pairs of eight passes on 3,000 units, repeated learned splits fell from 7.36 to 3.71 ms, dictionary splits from 7.28 to 3.55 ms, mixed lyrics from 6.17 to 5.02 ms, short beats from 0.60 to 0.39 ms and distinct words from 21.03 to 20.31 ms.

## Spotify controls and recording aliases

- **Motion.** Hold a live MediaQueryList per document in a WeakMap. Compared 4,909 simulated preference readings and events across three views with document replacements. All matched, with 4,521 vs 21 calls to matchMedia. The separate seasonal entry keeps its own listeners.
- **Spotify controls.** Compared 24,000 topbar anchor and bell results against a1e8107d. Bell lookups fell from 20,171 to 10,786. The seven menu selectors matched 49292b2b. For 10,000 submenu choices, list reads fell from 60,119 to 25,312. For 27,500 sidebar and playbar choices against 93941371, list reads fell from 118,806 to 57,584 and queries from 72,627 to 67,085. Also compared 3,200 playlist artwork searches, replacing 6,647 JS href reads with a native selector on the validated ID. These are operation counts using DOM substitutes, not browser timings.
- **Playlist observers.** Compared 4,000 mutation decisions against d1875556. Node reads fell from 8,885 to 4,496. Replaying 30,000 batches on arrays took 1.95 vs 1.46 ms for the local playback observer and 1.14 vs 0.92 ms for the recording column. Rechecked 30,000 playbar batches after sharing the node scan. Counts stayed identical.
- **Recording identity.** Matched 135,000 lookups across 15,000 writes, reassignments and deletions against 52c58780, including event and storage snapshots. Keeping a Map of winners slowed 14,000 six-release updates from 2.45 to 4.28 ms. Keeping only the last group took 2.35 vs 2.45 ms, while 90,000 repeated lookups fell from 3.52 to 1.64 ms and 24,000 alias lists from 5.60 to 1.34 ms. For groups of 125, 400 lists fell from 27.97 to 0.35 ms. The largest update case took 10.17 vs 10.90 ms. A single release needed 3.12 vs 1.39 ms for 90,000 alias lists.
- **Playlist export.** Compared 1,500 saved file lists against 2fdc8cf8. On 4,000 tracks with 120 unique URIs, 100 passes took 4.46 vs 1.81 ms. With 4,000 distinct recorded tracks, 20 passes fell from 10.68 to 8.91 ms. Empty libraries skip the scan. All timings in this section are local Node medians from minified Vite builds with 13 alternating pairs after warmup.

## Recording libraries and playlist rows

Local Node medians from minified Vite output, 13 alternating pairs after warmup. These measurements omit IndexedDB, network, browser layout and React rendering.

- **Playlist library.** Matched 7,500 generated count, retry and logging results, 155 paginated reads and 8,000 possible legacy candidates against f5b769bf. For 20 passes over 5,000 tracks and 1,000 recordings using lookup maps, default summaries fell from 12.17 to 1.65 ms, fully indexed from 10.77 to 4.35 ms, retries from 11.55 to 1.50 ms and logging from 11.63 to 7.91 ms. For 65 passes over current recordings, legacy checks fell from 8.14 to 0.12 ms, avoiding all 5,000 key lookups per pass. Mixed versions took 8.05 vs 5.86 ms.
- **Inventory.** Checked 8,000 inventory builds against 3d3b9c40 with both gap policies, including metadata references, timeline coverage, version maps and future numeric versions. Sorting only the generation groups preserves input order within each group. Ten passes over 4,000 records fell from 12.00 to 8.02 ms for V4, 7.78 to 5.75 ms for V1, 17.75 to 8.21 ms for V3 Opus, 15.30 to 10.86 ms mixed and 16.37 to 11.08 ms with irregular prefixes and future versions. A fixed four-pass version dropped unknown generations. Repeated dynamic scans saved 102 bytes but took 11.69 ms on the irregular input. A clean install at 5dd2b95b reproduced the working bundle and built the 34,456-byte events archive.
- **Aliases.** Repeated 135,000 lookups across 15,000 changes against 5dd2b95b with event and storage comparisons. Avoid visiting a large release group once per stored sibling. Tracking visited pairs slowed 15 flushes of 4,000 fully stored entries from 1.63 to 2.05 ms. Skipping that bookkeeping for pairs took 2.18 vs 1.94 ms in the final run, singletons 1.69 vs 0.99 ms and groups of 100 with 20 stored siblings 10.23 vs 1.09 ms. The recording warning only requests aliases inside an open popover with saved progress.
- **Track identification.** Checked 10,000 URI inputs against c9301e30. For 80 passes over 5,000 URIs, boolean validation took 21.15 vs 16.77 ms for catalogue tracks and 17.04 vs 14.08 ms for mixed inputs. Matched 72,000 simulated row lookups against e57b9d61, including React alternates, conflicting tracks, missing data and link fallback. Playback still made 169 availability selector calls on 90 rows. Playlist labels made zero. Across 45,000 reads with mocked selectors, playback took 20.14 vs 5.57 ms, committed playlist rows 25.85 vs 9.46 ms and other playlist rows 23.10 vs 7.41 ms.
- **Keyed reads.** Rechecked 8,000 ordered lists and maps plus 4,000 playlist coverage sets against 9df8577c. Exports, progress sorting and Auto Record can read the inventory map directly. Keep recent-first order for registration, storage and legacy verification. For ten passes over 4,000 records, keyed V4 reads fell from 9.78 to 4.37 ms, V1 from 7.07 to 1.72 ms and mixed from 12.05 to 6.91 ms. Including Auto Record set construction over 5,000 tracks with identity lookups, V4 took 12.54 vs 9.23 ms and mixed 14.94 vs 11.41 ms.

## Main build and lyric animation

- **Shared bindings.** Rolldown now imports selected standard functions once for the main plugin. This assumes those builtins remain stable after initialization. Clock and host APIs still use dynamic lookup. Main bundle size fell by 20,126 bytes. Node gzip on the payload fell from 1,329,396 to 1,328,998 bytes. Sharing just six Math functions saved 11,504 bytes but added 1,006 compressed bytes. Rejected a wider string transform with higher build and parse costs.
- **Build checks.** Restoring the original names at 2,364 references in unminified output left one difference across 76,106 lines. A constant count of 15 is now calculated at runtime. Keeping that constant folded added 411 bytes. Motion and recording timeline output matched over 37,200 synthetic comparisons. Alternating medians in ms were 304.09 to 307.69 for nine build pairs and 29.85 to 29.80 for 31 Node parse pairs. A clean archive matched the local SHA-256. The events build stayed at 34,456 bytes. Against archived master, full Node gzip was 1,622,209 to 1,342,339 bytes and median module parse over 21 pairs was 43.23 to 30.30 ms at c4b0ce20.
- **Splines.** Solve in place, prepare segment coefficients during tuning and reuse samples at 0 and 1. An initial equality check changed the sign of zero in an edge case. Using Object.is preserved all 142,300 numeric samples, including nonfinite values and extrapolation. All 46,800 synthetic motion outputs matched across presets and randomized custom settings. In 17 alternating minified Vite pairs, median ms were 4.17 to 2.26 for 2,700 preset builds, 9.29 to 9.11 for 500,000 direct samples, 6.70 to 6.20 for 32,000 letter waves, 3.22 to 1.96 for 45,000 countdowns and 6.88 to 5.87 for 160,000 words.
- **Held words.** Keep the original floating-point slot boundaries and write resting goals separately. Skipping untouched slots in the wave avoids a second timing scan. Rejected a combined loop that slowed finished words. Matched 51,140 boundary and scratch reuse cases plus 46,800 motion outputs. In 23 alternating pairs of 60,000 calls, active waves of 4, 16 and 32 letters took 6.00 to 6.00, 14.32 to 12.42 and 24.79 to 20.57 ms. Mixed 32-letter playback took 17.91 to 14.37 ms and finished waves took 5.98 to 3.43 ms. These isolate calculation time, excluding Spotify rendering.

## Translation and spectrogram controls

- **Translation selection.** Shared request logic now stops at the playback limit and skips redundant normalization of unchanged draft lines. Review previews still restrict requests to submitted text. Compared whitespace handling over all UTF-16 code units and matched 750 synthetic playback, review and creator results. In 13 alternating pairs with 140 plain lines, 340 preview selections took 8.10 to 3.07 ms, 240 review selections 8.98 to 3.07 ms and 65 creator selection and merge passes 13.67 to 3.89 ms. On mixed punctuation and Unicode the same figures were 8.40 to 8.34, 8.71 to 8.23 and 11.01 to 5.32 ms. One Japanese preview workload was slightly slower at 6.61 to 6.70 ms. A separate precheck for whitespace slowed mixed input and was dropped.
- **Batching.** Reused one URLSearchParams per request. Matched 971 local URL lists across all UTF-16 code units, malformed input and batch boundaries. In 15 alternating pairs on 250 lines, 170 URL generation passes went from 20.90 to 15.04 ms on plain text and 18.76 to 12.83 ms on Japanese. A manual encoder was faster but added 169 bytes over the first reuse version and duplicated browser rules. No translation service calls.
- **Controls.** Matched 2,000 generated button layouts, 1,500 changes and 11,119 callback events using production React elements with simulated hook dependency comparison. Compared rendered props with absent and undefined disabled equivalent. In 17 alternating pairs of 15,000 renders, all-changing inputs took 18.62 to 15.75 ms, mixed inputs 18.61 to 8.19 ms and scroll-like changes 18.40 to 6.92 ms. An earlier wrapper still took 21.65 ms on changing inputs. These measure element construction only.
- **Footer.** Across 700 synthetic attachments and 31,500 resizes including shortcut changes, selector calls fell from 82,530 to 1,267 and the combined button array was eliminated. Icon, wrap and placement results matched. Overflow checks remained at 236,679. Live collection maintenance and browser layout time still need profiling in Spotify.

## Stored ZIP exports and seeking

- **Archive checksums.** Compared minified builds to 6851fe17 in Node. The slice-by-8 CRC lookup uses 7 KiB more per export worker. Five 1 MiB Blob checksums fell from 8.50 to 3.65 ms and one 16 MiB Blob from 27.23 to 11.43 ms over 11 runs. Four-byte slices took longer on the large input. Sixteen and 32 did not justify their larger tables. Compared 5,000 irregularly chunked inputs with Node CRC-32, including unaligned views. Both implementations released the reader on failure. Matched 735 ZIP and ZIP64 records plus a complete 301-file, 4,672,341-byte archive. Writing timestamp flags directly brought 19,600 headers from 8.11 to 7.51 ms. Subclassing DataView and skipping zero fields each added 12 bytes.
- **Animation state.** Native private fields saved 725 bytes. Matched 150,528 spring states, 7,000 trail paths and 7,000 countdown frames against c8d75dae. Small differences in spring timings varied across runs and execution order. No speedup attributed to private fields.
- **Seeking.** Compared the final scheduler and animator against c8d75dae. Matched 169,851 simulated DOM writes and scheduling decisions plus 1,191,159 in a second run with irregular overlaps, clock jumps, missing ends and zero durations. Reuse the cumulative end index on seeks, leave active springs queued until settled and paint completed fills immediately. A separate fill loop cost 202 bytes. Sharing cursor advancement reduced size.
- **Frame costs.** Eleven-run Node medians with mocked elements, excluding browser layout and paint. For 200 long seeks across 900 mounted line fills, 13.74 to 5.93 ms. For 1,600 normal frames, 7.68 to 7.48 ms. With 2,000 unmounted rows isolating scheduling, 540 long seeks fell from 39.23 to 0.07 ms for word timing, 180 mixed seeks from 18.07 to 3.09 ms and 110 fill seeks from 16.07 to 5.85 ms. Forward scheduling took 0.44 vs 0.45 ms over 8,000 frames.

## Wrapped stories and playback

- **Artists.** Matched 7,200 synthetic layouts against fa29c5ae in minified Vite builds. Indexing every credit slowed 1,300 modern packs with 75 tracks from 3.90 to 9.06 ms. Check titles first and split credits on demand for packs. Index the first matching track for freeform stories. Node medians for 1,300 layouts with 75 tracks went from 3.58 to 2.38 ms for modern packs, 17.63 to 8.65 ms for legacy packs and 103.60 to 10.47 ms for freeform. The 75-track input exceeds the current 30-track parser cap. Seven-track modern packs went from 1.54 to 1.28 ms and freeform from 15.48 to 4.21 ms.
- **Rankings and cards.** Matched 10,000 rankings against 7040b493, then repeated against fa29c5ae with the final layout. For 2,000 top-five layouts, songs took 6.02 vs 3.57 ms and playlists 3.78 vs 2.20 ms. Matched another 10,000 layouts against 92a53019. Bypass picture grouping below two pictures and stop counting words once density is known. For 1,600 layouts, 36 lines took 15.10 vs 5.70 ms, plain cards 3.73 vs 3.14 ms and genres 1.39 vs 1.27 ms.
- **Preloading.** Matched upcoming tracks, playlist covers and ranking, first tracks and quiz keys on 2,500 recaps against 9639ebb9. For 9,000 early hits with a later artist pack, 9.95 to 0.20 ms. Direct artist packs varied with warmup order, including 3.41 to 4.17 ms over 4,000 and 7.59 to 6.73 ms over 9,000. Sharing playlist layouts took 9.16 vs 4.39 ms for 1,300 recaps. Reverted a single loop over track starts and previews. It was slower across all four track counts.
- **Parsing.** Matched 2,509 payloads against 959bad76 including dropped quiz choices and list boundaries. For 75 parses of 30 stories each, plain recaps took 4.30 vs 3.18 ms, quizzes 12.30 vs 9.02 ms, artist cards 41.50 vs 32.33 ms and mixed recaps 16.51 vs 13.14 ms. These measurements exclude Spotify playback, React and network requests.

## Recording writes and lookups

- **Recording gaps.** Walk the sorted saved ranges alongside the gaps, then again alongside the combined gap and silence repairs. Compared minified Vite builds with 12786b34 in Node. Matched 6,500 generated tiles (518,100,000 bytes, 19,896 conflict reports). Over nine trials, 170 writes into 400 small gaps fell from 55.62 to 17.03 ms. Two thousand appends took 10.46 vs 10.43 ms and 250 writes with 50 gaps took 227.66 vs 223.54 ms.
- **Crossfades.** An exact match still confirms a repair. Skip writing a blend of identical samples. After separating the tile writer from storage and passing numeric endpoints, matched another 6,500 tiles (520,954,800 bytes and 21,917 conflicts) against 12786b34, including silence, near matches and opposing samples. For 300 two-gap updates with buffer resets, 9.76 to 4.60 ms on identical overlaps and 9.52 to 9.31 ms on near matches. Matched splitting and joining 4,000 packet batches against fa7693e9.
- **Storage.** Compared 6,144 coverage, tile, bounds, location, layout and timing reads against f8b6d300 on simulated IndexedDB stores with mixed versions, seals, sample rates and pending repairs. Selected keys, repairs and results matched. Removed 8,601 metadata requests. Ordinary IDs without repairs used 5 vs 13 for layout and 6 vs 14 for timing. Reading both formats for every query cost 59 extra requests on direct keys with pending repairs, so request just the raw metadata for layout. Timing and layout use a fresh snapshot after a gap repair. Real IndexedDB latency and transaction lifetimes in Spotify remain unmeasured.
- **Track codes.** A direct await reordered requests in 12 of 800 synthetic cases. Deduplicating promises while retaining resolved entries in each batch matched results and call order against 3e356a5a for 2,000 cases with up to four concurrent callers. Across 17 runs of six 2,000-track batches, 8.85 to 6.41 ms for complete responses and 9.43 to 8.99 ms for partial responses. Fallbacks over 25 batches of 500 tracks took 9.26 vs 9.17 ms after a failed bulk request. Excludes network latency.

## Constructors and Genius links

- **Standard bindings.** Capture 28 additional built-ins at startup in the main bundle. This assumes their global bindings remain stable. Keep host APIs and the clock dynamic. Matched 76,206 unminified lines against a64ce044 after normalizing 1,911 references, purity markers, Error stack syntax and Number.NaN. Repeated the 6,144 storage and 10,000 layout comparisons. Saved 6,040 bytes and reduced Node gzip for the payload from 1,329,831 to 1,327,311 bytes. Vite build medians over nine pairs were 306.09 vs 308.95 ms. Node parse medians were 30.73 vs 31.05 ms over 31 pairs and 35.76 vs 35.81 ms over 71 pairs. No clear timing gain.
- **Genius validation.** A trial sharing decodeURIComponent revealed the minifier dropped an unused decode call in production. Consume its result and skip URL parsing for simple IDs and canonical links. Matched 12,000 page normalizations and 16,500 inputs against b51256fc in minified Vite builds. Rejected 1,500 malformed encodings previously accepted. Node medians over 15 trials of 30,000 calls went from 63.57 to 1.68 ms for numeric IDs, 8.80 to 1.88 ms for song URLs and 8.39 to 2.56 ms for plain share links. Escaped links took 12.76 vs 12.96 ms and encoded Unicode took 13.23 vs 16.72 ms with validation restored.
- **Clean build at 116b45b4.** A clean install produced the same SHA-256. Installed 19 packages with 825 files totaling 69,781,418 bytes. Events built to 34,456 bytes and the Beat Saber companion to 79,513 bytes. Including notices, archived master vs this build measured 3,883,072 vs 2,579,683 bytes, 1,622,209 vs 1,340,532 bytes with Node gzip. Median Node module parse across 21 alternating pairs fell from 43.34 to 30.81 ms. This excludes Spotify startup and module evaluation.

## Replay clips and metadata

- **Replay.** The initial linear search matched 25,003 selections. For 12,710 selections among 100 segments, the median fell from 33.58 to 3.43 ms. Tried merging two ordered lists in the tile writer. Dropped it after 198 extra bytes and mixed timings, including 37.48 to 39.34 ms for 200 repair writes. Instead, bridge legacy gaps while selecting a clip and stop when candidates get farther away. Check completeness on the original timeline. Matched 10,000 timing results and 60,000 replay selections against 48bc6092 in minified Vite builds. Over 13 alternating trials of 2,400 fragmented 240-tile tracks, timings fell from 18.81 to 8.78 ms on legacy recordings and 8.93 to 8.71 ms on V4. Selections including layout took 28.74 vs 9.72 ms for legacy, 31.63 vs 11.99 ms for V4. Continuous recordings took 6.37 vs 6.40 ms and 6.20 vs 6.22 ms.
- **Metadata.** Share missing-field writes across track labels and recording codes. Across 1,400 simulated store updates, records, 345,320 reads and 175,262 writes matched 35302719. Grouping calls to the batch API brought total transactions from 40,889 to 4,800. In a separate 1,850 comparisons against 6b8e5850 with up to four concurrent callers, matched request order, saved code order, key selection and indexed state. Persistence calls fell from 262,736 to 110,073 with at most 50 changes each. Over 17 alternating trials of ten 2,000-row playlists with supplied codes, medians fell from 10.67 to 7.71 ms. Fifteen 500-row bulk lookups took 6.58 vs 6.40 ms for complete responses, 9.57 vs 8.02 ms partial and 9.25 vs 9.13 ms falling back to singles. Node timings use a stub writer and omit IndexedDB and network latency. Batched changes share a transaction, including rollback on a failed write.

## Storage and animator settings

- **Local storage.** Preserve explicit JSON null, propagate mandatory errors and handle optional reads and writes separately. Compared minified Vite builds in Node against a324cdff. Matched 3,000 simulated JSON and settings sequences, including denied access. Over 13 trials of 75,000 missing keys, median time fell from 2.49 to 1.04 ms. Reading 1,800 populated 3,193-character records took 7.61 vs 7.63 ms. Another 1,600 sequences matched events, errors, preferences, saved private builds with dummy keys, terms and 4,800 draft writes, including 1,083 failures. The mock excludes real disk and browser storage costs.
- **Tuning.** Matched 54,000 results against 5984ae8a, including imports of both code formats, invalid settings, duplicate IDs, order and serialized values. All 11 parameter definitions and defaults matched after grouping related sliders. For 2,500 loads, medians fell from 11.14 to 0.62 ms with three presets and 120.11 to 1.00 ms with 40. For 9,000 custom playback settings, 10.10 to 1.91 ms. Reading 300 full settings objects with 40 presets took 26.40 vs 14.23 ms. Nine pairs for loading, 13 for the other timings.
- **Settings.** Compared 9,500 settings records per change including migrations, unknown fields, property order, denied access and malformed data. Removing legacy keys from the parsed source slowed 900 typical reads from 11.53 to 19.58 ms. Instead overlay defaults once, preserve unknown data properties and keep legacy fields separate. Over 13 pairs against 630e2866, 900 typical reads fell from 10.96 to 8.77 ms, large records from 23.74 to 20.25 ms and small partial records rose from 0.85 to 1.02 ms. Using the direct path for seven unmodified flags then brought 900 typical flag reads from 8.73 to 4.25 ms and missing records from 0.49 to 0.03 ms.
- **Clean build at a205e554.** The archived branch built to the same SHA-256 after a clean install. The companion measured 78,697 bytes and events 34,456 bytes. With notices, archived master vs branch measured 3,883,072 vs 2,576,089 bytes, 1,622,209 vs 1,340,350 bytes using Node gzip and 44.04 vs 30.61 ms for median Node module parsing over 21 alternating pairs.

## Wrapped story rendering

- **Words.** Minified Vite builds in Node matched 9,800 generated layouts, durations and title checks against 779f8d45. Compared counting and title checks across all UTF-16 code units in context. Scanning ASCII by hand helped short Latin lines but lost on mixed scripts. Using a bounded whitespace regex, medians over 13 alternating pairs of 2,600 durations fell from 5.36 to 2.88 ms with seven story and three reveal lines, and from 52.67 to 2.76 ms at 30 and nine. For 1,300 layouts, 5.19 to 4.17 ms and 15.70 to 12.33 ms respectively.
- **Counters.** Compared 1,808 simulated animations, including delays, interruptions and reduced motion. All 196,239 frame callbacks matched in display value, tier, color, duration and completion. At 60 Hz a count from 28 to 31 triggered 3 state changes vs 84 and a six-tier count to 123,456 triggered 262 vs 410. At 120 Hz, 3 vs 169 and 517 vs 819. The frame clock stays active during pauses. Counts use mock hooks, excluding React scheduling and browser paint.
- **Stories.** Compared with 9455738d. Matched 6,800 layouts, serialized component trees and download card data, plus 226 groups of summaries. Across 13 alternating pairs, generating 4,500 large card descriptions fell from 6.42 to 0.58 ms, rankings from 3.57 to 0.55 ms. Generating 1,600 large trees and card descriptions took 17.37 vs 11.19 ms. This excludes image loading, canvas encoding and React reconciliation. Setup now collects the hero and playlist flag once. Initial rankings took 9.99 vs 10.09 ms per 2,600 layouts after removing the intermediate sizing array. The mixed 6,800-layout batch took 24.30 vs 24.16 ms. Changing spread order, Object.assign and explicit copies showed no consistent gain.

## JSX and preset import

- **JSX.** Vite binds 38 repeated HTML and SVG names to the host's createElement, leaving the props and children in place. Reversing the edits restored 2,422 calls across 96 transformed files byte for byte. Matched 200 generated production React 19.3.1 trees, including spread props, keys, refs, empty elements, fragments and arrays. Across 21 alternating pairs, 50,000 small trees took 13.48 vs 13.64 ms and 1,600 larger trees 14.57 vs 14.78 ms. This saves 14,456 bytes with no measured rendering gain. Syntax traversal added about 130 ms to a warm Vite build (323 to 454 ms, nine pairs). A separate parser took about as long. Rejected string aliases, which increased gzip size, and a faster text substitution that could rewrite strings in source.
- **Preset import.** Compared against 6d09c6a2 using 5,510 generated codes, of which 2,783 were valid. Matched settings, duplicate names and validation errors with both native and fallback decoding, ignoring randomized IDs. Across 13 alternating pairs, 16,000 current imports took 40.91 vs 24.51 ms and 1,800 legacy imports took 36.43 vs 5.66 ms (36.67 vs 6.06 with the fallback). For 55 large legacy imports, 100.73 vs 3.10 ms.
- **Rebuild.** A clean archive install at 6c4a5e22 reproduced the plugin byte for byte. The events build produced 34,521 bytes. Full plugin including notices measured 1,339,640 gzip bytes vs 1,622,209 for archived master. Node module construction took 90.77 vs 59.20 ms for master and branch in this run (21 alternating pairs). Absolute times vary with machine load. This excludes evaluation and Spotify startup.

## Creator row clock and Genius alignment

- **Row work.** Isolated the compiled Creator row JSX with production React 19.3.1, simulated hook dependencies and a controlled clock. Compared against be12b351. Matched serialized elements and follow targets over 51,840 row visits, 1,440 ticks and 124 editor refreshes, including seeks, overlapping words, split readings, partial timings, empty rows and reversed units. Checked replacement handlers on each refresh and simulated the order of cursor and follow effects. Of those row visits, 48,102 reused the previous element. Thirteen alternating pairs of 120 ticks took 13.14 vs 1.22 ms for 18 lines, 14.97 vs 1.56 ms for 120 lines with windowing, and 15.91 vs 1.77 ms with split readings. Refreshing callbacks every ten ticks took 12.76 vs 2.98 ms. Refreshing every tick varied from slightly slower to slightly faster. The first pass always rebuilt rows with split readings. Checking their timing bounds addressed this. These figures exclude React reconciliation, scheduling and actual scrolling. Verify playback following, keyboard taps and walkthrough transitions in Spotify.
- **Genius.** Extracted the alignment request from the editor. Compared with 9d5dbbf3 on 1,300 simulated requests and 2,600 seed comparisons, matching request serialization, returned data, voice colors and local fallback decisions. No live requests. Across 13 alternating pairs, preparing and accepting 95 drafts of 40 lines took 8.18 vs 6.87 ms and 11 drafts of 320 lines took 8.90 vs 7.05 ms. Rejecting a retimed first word took 4.46 vs 3.47 and 4.80 vs 3.53 ms respectively. Checking 4,000 nearly unchanged 320-line seeds took 33.33 vs 2.71 ms. Rejected Object.assign for unit fields because it slowed the same small draft batch from 8.59 to 9.07 ms.

## Event handling and cache lifetime

- **Event handlers.** Restoring the original method calls yielded matching syntax trees across 69 callers after import, type and whitespace normalization. Checked 231 direct method calls and 29 callbacks, including preventDefault before stopImmediatePropagation and the reverse order of cancellation and propagation in Wrapped. Matched 2,000 simulated method traces, including throwing methods. Across 19 alternating pairs, 200,000 Node EventTarget dispatches took 5.08 vs 5.11 ms. Preparing 400,000 synthetic sets of three handlers took 5.56 vs 4.20 ms. Separately rejected sharing 26 JSX prop names using computed keys. This reduced raw size by 10,136 bytes but increased Node gzip size by 426 bytes.
- **Cache policy.** Shared 25 bounded writes and four trim calls without changing limits or refreshing existing keys implicitly. Compared 22,000 insertions across 11 sizes, plus 1,250 burst and return identity cases. For 250,000 writes in 17 rotating trials, input cycling through a small cache took 6.90 vs 6.95 ms, a larger cache 16.10 vs 16.08 ms, repeated writes 1.75 vs 1.84 ms and mixed writes 16.56 vs 16.44 ms. This is a size and maintenance change. Keeping a key iterator across writes helped large streams but slowed small caches and added storage. Kept fresh iterators.
- **Gallery.** Reused the same request identity guard in 18 places. Simulated 120 request sequences including 80 late failures after eviction. Compared to f6d35477, stale gallery failures caused zero extra loads vs 80 previously (4,240 vs 4,320 total lookups). Active failures still allowed retries. Checked 20,000 Map and WeakMap identity cases per build. At 85a16434 the clean archive install reproduced the main bundle exactly and built the 34,521-byte events asset.

## Spotify metadata and spectrogram palettes

- **Catalogue IDs.** With 17 alternating minified runs of 20,000 IDs, track ID conversion took 5.34 vs 17.25 ms and artist conversion took 11.16 vs 19.28 ms. Matched 25,009 round trips plus 25,000 random base-62 strings and each digit in every position. A per-character loop alone gave little change. Grouping eight digits keeps Number operations exact and reduces BigInt work.
- **Byte formatting.** Matched 45,000 native, clamped and fallback inputs. Across 15 runs of 20,000 conversions, the 3-byte clamped palette case took 0.68 vs 7.02 ms. Native 16-byte and 32-byte formatting took 0.78 and 1.03 ms vs 17.21 and 29.18 ms. Older clients use a digit lookup loop.
- **Track records.** Matched 25,002 synthetic protobuf and JSON cases against 6293b04d, including malformed data, missing primary codes, alternate recordings and duplicate fields. Over 13 alternating runs of 5,000 tracks, decoding took 9.02 vs 15.17 ms and decoding plus normalization took 20.77 vs 29.00 ms. A separate list of field numbers ran slightly faster in one comparison but duplicated the schema. Kept the smaller per-field handlers. The canonical ISRC shortcut initially slowed down padded values. Checking length first gave 1.15 vs 2.49 ms for 50,000 canonical codes and 5.13 vs 5.24 ms for padded codes.
- **Artwork.** Matched 40,010 barcode inputs and 10,000 album records against dca1b53a. Across 13 runs, 20,000 barcode checks took 0.95 vs 4.20 ms and 10,000 album selections took 0.87 vs 3.51 ms. Metadata timings exclude requests and response parsing outside the functions measured.
- **Palette previews.** Compared all 256 RGBA entries, stops and gradients in 5,008 palettes against c44345a3. Across 11 runs of 500 table and preview builds, Icy Blue took 4.29 vs 58.54 ms, Green 4.20 vs 44.70 ms, Grayscale 1.14 vs 15.87 ms, Inferno 2.10 vs 13.12 ms and randomized custom palettes 3.37 vs 15.40 ms. Excludes canvas, React and audio processing. A clean ec37cf73 build matched the working bundle and built the 34,521-byte events asset.

## Playlist queues and local lyrics

- **Queue construction.** Compared 16,200 cases with 9dbc6792 including duplicates, original object identity, unavailable entries, sparse sorted input, local replacements and errors. Pushing sorted items as the array grew slightly slowed a large mixed queue. Preallocated the sorted queue and reused the original UID map for duplicate detection on local playlists. Across 17 pairs of ten 10,000-track queues, sorted took 2.07 vs 2.63 ms for playable rows and 2.57 vs 2.89 ms for mixed. Local playback preparation took 4.06 vs 6.31 and 5.99 vs 8.50 ms respectively.
- **Cached playback.** Kept the page copy for Spotify callers only. A separate snapshot function changed notification order relative to concurrent recording lookups. Returning early within the existing async function preserved the order across 1,000 simulated sequences against c2108d49. Included mutation of returned pages, concurrent playlist and list requests, invalidation and both sort modes. For 2,000 cached starts of 100 rows the 15-pair median fell from 6.77 to 5.90 ms. For 20 starts of 10,000 rows it fell from 5.38 to 5.15 ms. One playlist read per variant.
- **Local files.** Matched 20,000 URI reads, 10,000 mock stored match reads, 52,302 candidate comparisons and four library scans against 19b777bc. Reusing decoded tags improved the fully saved and fully tagged cases after an initial slowdown. Across 13 pairs of four 3,000-track scans, no saved codes took 5.53 vs 29.42 ms, mixed codes 10.56 vs 28.62 ms, fully saved 19.89 vs 35.94 ms and tagged 3.36 vs 11.37 ms. Used memory storage. Checking escapes per component avoided decoding untouched fields in mixed URIs. Fully percent-escaped inputs were similar, with a small cost for malformed escapes.
- **Recording matches.** Matched 15,000 simulated manual, automatic and suggested local lookups against 4f29317f, including errors, request order and saved data. Over 11 pairs, 1,500 suggestions with eight results took 5.54 vs 6.51 ms when unanimous, 5.07 vs 6.12 ms with conflicts and 4.84 vs 5.90 ms with missing codes.
- **LRC.** Against 9e871ecc, matched 12,000 synthetic inputs including offsets, embedded and repeated timestamps, malformed tags, blank rows, mixed newlines and fractional seconds. Across 13 pairs of 240 parses of 250 lines, ordered took 8.39 vs 26.48 ms, repeated 17.34 vs 39.87 ms, shuffled 11.63 vs 29.48 ms and plain 1.84 vs 2.85 ms. Separate prefix matching was 40 bytes smaller and took 11.22 ms ordered.
- **Clean build at 6e95ae23.** Same bytes after a fresh archive install, with 78,947 bytes for the companion and 34,521 for events. Node gzip including notices measured 1,622,209 vs 1,339,450 bytes for archived master vs branch. Node module parse medians were 41.82 vs 29.93 ms over 21 alternating pairs. No Spotify runtime or network latency included.

## Vocal timing, Genius backing vocals and draft imports

- **Timing.** Compared 2,500 timing results and 450 playback scenarios against 560a9522 including reuse and fallback words, with playback word splitting stubbed. In 13 alternating minified Vite pairs of 75 conversions of 150 lead groups with occasional backgrounds and 12 syllables, median time fell from 10.23 to 9.08 ms without readings and 13.56 to 12.50 ms with partial readings. In 17 pairs on 100 lines, 1,500 unchanged Apple line-timed conversions took 1.88 vs 0.66 ms. For 35 word-timed conversions, Apple took 9.94 vs 9.37 ms and lrc.red 7.93 vs 7.47 ms. Seventy LRCLIB estimates took 12.89 vs 11.85 ms. Faster concatenation retained 5,077 vs 3,532 KiB per result for 400 groups of 60 syllables with readings. Kept array joins, within 0.02 KiB of the baseline in six scenarios over seven pairs of ten retained results after forced collection.
- **Genius imports.** Matched 15,000 texts and 2,000 draft comparisons against 34bb93af. An early version slowed unmatched parentheses from 8.91 to 10.13 ms. Starting at the first opening parenthesis fixed that. Over 13 alternating pairs of 70 conversions of 300 lines, plain LF took 7.11 vs 0.039 ms, CRLF 7.07 vs 0.39, mixed 14.46 vs 5.01, all grouped 34.41 vs 16.29, nested 40.34 vs 19.29 and unmatched 8.35 vs 1.21.
- **Draft units.** Compared against 1c531c0f on 18,000 draft and unit operations, all 65,536 UTF-16 values in context, 30,000 repeated sounds and 10,000 generated symbol splits and repeated drafts. Outputs matched with independent timing units. Caching every split slowed unique Japanese lines from 5.97 to 7.52 ms. Keep only Intl splits for the duration of an import. Directly split runs containing only Han ideographs and Hangul syllables in the specified ranges. Keep marks, punctuation and kana in the general path.
- **Import medians.** In 19 alternating pairs of 30 imports of 200 lines, Latin took 6.25 vs 1.99 ms, Greek/Cyrillic/Arabic 8.77 vs 3.19, Han 7.55 vs 5.52, Hangul 9.49 vs 6.57, mixed Japanese and Korean 12.59 vs 10.67, hyphenated 12.05 vs 10.88 and explicit boundaries 7.28 vs 7.34. Editing Latin took 3.08 vs 1.78 ms. Six imports with repeated complex clusters took 12.68 vs 1.52 ms, unique short Indic words with numeric suffixes 3.02 vs 3.19 and unique Japanese 1.21 vs 1.07. ICU timings varied between processes.
- **Build.** Clean install reproduced the full bundle at 940a2e5a. Companion 78,947 bytes, events 34,521 bytes. Node gzip including notices measured 1,622,209 vs 1,339,774 bytes from archived master to branch. Median Node module parse over 21 alternating pairs took 42.30 vs 29.99 ms. These are local measurements without Spotify.

## Browser calls, playlist matching and companion preferences

- **Browser calls.** Rolldown shares 20 direct calls in the main bundle. Reversing the 931 call replacements gave 75,836 identical unminified lines against d7c0654b. Matched 5,000 simulated calls with local shadowing, replacement hosts, receivers and 0 to 5 arguments. Dynamic helpers pass through every argument and resolve the method after evaluating the arguments. Do not include optional APIs, detached method references or arguments that change the host method. Mock timers, clocks and DOM calls had similar timings. Native Node EventTarget results varied across processes. Nine alternating build pairs took 458.81 vs 452.98 ms median and 31 Node parse pairs 30.54 vs 30.43 ms. The benefit is size, down 13,278 bytes raw and 949 bytes in Node gzip on the payload.
- **Playlist matches.** Compared against 65c4f39b with in-memory storage and simulated paging, lookup failures and cancellation. Matched 261,224 rows, 12,183 lookups, 1,503 replacements, ordering and row identity across 1,600 scenarios. Over 13 alternating pairs on 3,000 tracks, five passes took 5.17 vs 3.13 ms for playable lists and 5.60 vs 4.93 with sparse matches. Four unrelated passes took 6.26 vs 5.80 ms. Seven untagged passes took 6.95 vs 6.89 ms. Six passes with 800 matches took 7.14 vs 5.29 ms. Four passes with 180 identically titled tracks and multiple artists took 47.14 vs 2.21 ms, and with 250 duration mismatches 89.57 vs 1.04 ms. Indexing wanted titles first slowed unrelated tracks, so index the library only after finding an unavailable row.
- **Names.** All UTF-16 code units in context, 50,000 generated names and null, missing and empty values matched. Skip NFKC for ASCII and redundant replacements for single spaces. For 75,000 calls, multiword ASCII took 26.41 vs 5.47 ms, Cyrillic 17.73 vs 8.64, Arabic 16.23 vs 7.76, Japanese 6.44 vs 6.46 and fullwidth Latin 10.50 vs 11.71. An earlier ASCII-only shortcut slowed most other scripts.
- **Whitespace.** Reused the cleanup in ten modules. Against 023196fa, compared all UTF-16 units in context, 50,000 generated labels with song part, singer and bare header parsing, 15,000 Genius imports, 2,000 drafts, 2,500 timing results and 450 playback scenarios. Over 13 pairs, 150,000 short labels took 10.27 vs 4.26 ms and long labels 27.76 vs 8.18. Mixed tabs and repeated spaces rose from 11.71 to 13.39 ms. For 40,000 section headers with singers, 18.15 vs 9.61 ms. Avoiding repeated whitespace scans reduced 200 long padded headers from 34.85 to 0.64 ms. Seventy 300-line Genius imports with backing groups took 15.33 vs 9.01 ms, nested groups 18.67 vs 18.85. Seventy estimated lyric conversions took 11.22 vs 10.32 ms.
- **Companion.** At c77b62a0 a clean install reproduced the plugin, with 34,521 bytes for events and 79,042 for the Beat Saber companion. Sharing all the standard bindings saved 1,409 raw companion bytes but added 228 gzip bytes. Rejected it. Reading just the seven lookup preferences with the same migrations removed animation code and brought the companion to 71,772 bytes at 0a9bde82. Main plugin grew by 196 bytes. Compared 11,511 stored settings cases, including legacy flags, property order, save output, unknown keys, malformed records and denied storage. All full settings and lookup fields matched c77b62a0. Over 17 alternating Vite/Node pairs, 900 typical standalone preference reads took 8.71 vs 4.23 ms, 300 large reads 7.43 vs 5.24 ms, and 5,000 missing records 3.21 vs 0.96 ms. Typical full settings reads took 9.04 vs 8.34 ms.

## Follow-up measurements

Profile long sessions, seek-heavy playback, large TTML drafts and low-end GPU rendering in Spotify. Check local cover orientation and color across video transitions. Include offline startup and a clean dependency install in release validation.
