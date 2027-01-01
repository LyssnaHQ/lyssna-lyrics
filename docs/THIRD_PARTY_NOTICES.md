# Third-party notices

## New Year audio

`src/countdown.ogg` comes from Lyssna's desktop app. It mixes [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) recordings from Freesound, including [New Year's Eve countdown](https://freesound.org/people/TRP/sounds/573624/) by TRP, [distant fireworks and shouts](https://freesound.org/people/Matteo_Fusi/sounds/843937/) by Matteo_Fusi, [New Year's Eve in Athens](https://freesound.org/people/felix.blume/sounds/372088/) by felix.blume and [distant crowds in Brisbane](https://freesound.org/people/Yoyodaman234/sounds/667594/) by Yoyodaman234.

`src/fireworks.ogg` mixes three CC0 recordings from Freesound, [whistle and pop](https://freesound.org/people/Rudmer_Rotteveel/sounds/336008/) by Rudmer_Rotteveel, [aerial burst](https://freesound.org/people/johnnyguitar01/sounds/422079/) by johnnyguitar01 and [crackle](https://freesound.org/people/LukaCafuka/sounds/750682/) by LukaCafuka.

## Performance Adviser

The Spotify performance tweaks adapt code from [10k-Reaper's Performance Adviser](https://github.com/10k-Reaper/spicetify-extensions/blob/976bdc22701f3a35907c57f6f2ed9d36eaa2e9f3/perf-adviser.js).

MIT License

Copyright (c) 2026 10k-Reaper

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Fraktality/spr

The analytic spring in `src/lyssna/motion-springs.ts` is a port of [Fraktality/spr](https://github.com/Fraktality/spr).

MIT License

Copyright (c) 2023 Fractality

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

The Lucide icons are distributed under the ISC license. Some are derived from Feather under MIT. The [Lucide license](https://github.com/lucide-icons/lucide/blob/main/LICENSE) accompanies the built plugin.

The Settings footer uses the official [Discord symbol](https://discord.com/branding) and [Ko-fi cup](https://more.ko-fi.com/brand-assets) as link icons, with custom outlines for their idle states. The marks belong to their respective owners.

Lyssna's gibberish dictionary and filter, and the full screen transport glyphs, come from [the pixels-spicy-lyrics fork](https://github.com/iPixelGalaxy/spicy-lyrics) under AGPL-3.0. The app snapshot records the source revision in `src/lyssna/UPSTREAM`.

The desktop Lyssna fonts are [Inter](https://github.com/rsms/inter) by the Inter Project Authors under the SIL Open Font License and [Metropolis](https://github.com/chrismsimpson/Metropolis) by Chris Simpson under the Unlicense. Their license texts accompany the built plugin.

Lyssna also loads [Vazirmatn Non-Latin v33.003](https://github.com/rastikerdar/vazirmatn/tree/v33.003/misc/Non-Latin) for Arabic and Persian text. Copyright 2015 The Vazirmatn Project Authors. The built plugin includes the SIL Open Font License 1.1 and copyright notice. Local copies of Inter and Vazirmatn omit PostScript glyph names.

The East Asian fallbacks are WOFF2 subsets of [Noto Sans CJK 2.004](https://github.com/notofonts/noto-cjk/tree/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans). Hangul and kana use the Korean variable font. Han characters use the Simplified Chinese bold font. Copyright 2014-2021 Adobe. The built plugin includes the SIL Open Font License 1.1 and copyright notice.

## Lyric romanization

The WebAssembly romanizer uses [Lyssna's lyric-romanize crate](https://github.com/LyssLabs/lyssna-app/tree/679211d7b8b3f67649270df13653c232318f0598/crates/lyric-romanize) under AGPL-3.0. The plugin includes its source and a browser adapter in `crates/lyric-romanize`. Run `npm run build:romanization` with Rust's `wasm32-unknown-unknown` target to regenerate the downloadable engine.

Japanese uses [Lindera IPADIC](https://github.com/lindera/mecab-ipadic). Chinese uses the pinyin-converter 0.1.0 dictionary, compiled by `scripts/build-pinyin.mjs`. See `crates/lyric-romanize/licenses` for notices.

The lyrics view adapts [Lyssna's lyric-engine algorithms](https://github.com/LyssLabs/lyssna-app/tree/679211d7b8b3f67649270df13653c232318f0598/crates/lyric-engine) under AGPL-3.0. The original Rust source is in `crates/lyric-engine`.

## Ask DJ voice recognition

Voice recognition downloads [Transformers.js](https://github.com/huggingface/transformers.js/blob/3.8.1/LICENSE) under Apache 2.0, [ONNX Runtime Web](https://github.com/microsoft/onnxruntime/blob/main/LICENSE) under MIT, and the [quantized English Whisper tiny model](https://huggingface.co/Xenova/whisper-tiny.en/tree/79fb389fc764e7c395bd330e9531d9d32ada7049) from Hugging Face. Whisper's original [code and model weights](https://github.com/openai/whisper/blob/main/LICENSE) are MIT-licensed. The converted model is listed under Apache 2.0.

## Wrapped artist messages

Wrapped's local AAC decoder uses [Symphonia 0.5.5](https://crates.io/crates/symphonia/0.5.5) under the [Mozilla Public License 2.0](https://www.mozilla.org/MPL/2.0/). The source and dependency lockfile for the WebAssembly build are in `crates/wrapped-audio`. Run `npm run build:wrapped-audio` with Rust's `wasm32-unknown-unknown` target to regenerate the decoder. Its dependency notices accompany the built plugin.

Listening Place uses [Cisco OpenH264](https://github.com/cisco/openh264) compiled by [OpenH264 Kotlin Multiplatform](https://github.com/Enaium/openh264-kmp) for H.264 playback. The licenses accompany the built plugin.
