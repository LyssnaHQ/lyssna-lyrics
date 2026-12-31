# Lyssna Lyrics 2.0.0 performance highlights

## Smaller updates

- **78.3% smaller plugin file.** Before transfer compression, 1.9.2 was 3.89 MB. Beta and Canary build `2.0.0-a676c9b0` is 846 KB.
- **Reusable fonts.** Spotify can cache all 14 fonts separately and reuse them across plugin updates.
- **Fewer dependencies.** Direct runtime npm dependencies fell from 12 to zero. The project now ships the library code and data it uses.

## Playback and Now Playing

- **Less work during playback.** With 30 progress updates per second, the playback view needed 6 React renders instead of 135 over 260 simulated frames.
- **Faster lyric seeking.** Updating lyrics for 58 seeks through 500 lines took 0.16 ms in total, down from 6.64 ms.
- **Smoother sidebar opening.** When Now Playing widened from 280 to 420 px mid-slide, the largest single-frame jump fell from 153 to 37 px. The header and player stayed still.
- **Less GPU work.** Kawarp resized the artwork buffer once per slide, down from 18 times on opening and 17 on closing. Drawing a 640 x 322 cover took 30% less GPU time on a Radeon RX 9070 XT.
- **Lower memory use.** Pausing a 1080p video background for 30 seconds freed 14.25 MiB of GPU memory on the same card. The first frame after resuming took slightly longer.

## TTML Creator and recording

- **74% less time updating long drafts.** In a 2,100-line draft, 120 playback updates took 3.89 ms instead of 15.10 ms.
- **Faster audio repairs.** Repairing one gap took 8.99 ms instead of 17.18 ms. Across 236 simulated interruptions at the start of a take, exact recoveries rose from 162 to 236.

File sizes and dependency counts compare releases. The other figures come from isolated benchmarks with simulated input. Timings are medians.

[Measurements and methods](https://github.com/LyssnaHQ/lyssna-lyrics/blob/cdba5c02e915199de6fcc8e7fca03dc1ecb6beb4/PERFORMANCE.md)
