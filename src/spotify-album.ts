import type { TtmlTrack } from "./host";

export type SpotifyImage = { url?: string; width?: number; height?: number };

// Playback can infer missing dimensions from Spotify artwork IDs. Recording
// exports use explicit sizes only. Album order wins ties in both places.
export function largestCover(album?: SpotifyImage[], track?: SpotifyImage[], inferSize = false) {
  if (!album && !track) return;
  let url: string | undefined;
  let largest = 0;
  for (const images of [album, track]) {
    if (!images) continue;
    for (const image of images) {
      if (!image.url) continue;
      const size = image.width ?? image.height ?? (!inferSize ? 0 :
        image.url.includes("ab67616d0000b273") ? 640 : image.url.includes("ab67616d00001e02") ? 300 : 0);
      if (!url || size > largest) {
        largest = size;
        url = image.url;
      }
    }
  }
  return url;
}

export function copyrightTexts(album: TtmlTrack["album"], type: "C" | "P") {
  if (!album?.copyrights?.length) return;
  const texts: string[] = [];
  for (const entry of album.copyrights) if (entry.type === type) texts.push(entry.text);
  return texts;
}
