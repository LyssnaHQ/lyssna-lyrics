const playbackEvents = ["loadeddata", "playing", "pause", "seeked"];

export function watchArtwork(
  video: HTMLVideoElement,
  refresh: () => void,
  event: "timeupdate" | "emptied",
  handle: () => void,
) {
  const page = video.ownerDocument;
  for (const name of playbackEvents) video.addEventListener(name, refresh);
  video.addEventListener(event, handle);
  page.addEventListener("visibilitychange", refresh);
  return () => {
    for (const name of playbackEvents) video.removeEventListener(name, refresh);
    video.removeEventListener(event, handle);
    page.removeEventListener("visibilitychange", refresh);
  };
}
