import type { Host } from "../host";

// Spotify can mount playlist controls and library tiles anywhere under body.
// Subscribe only while needed. Callers without history events keep the DOM fallback.
export function playlistObserver(callback: MutationCallback, attributeFilter: string[]) {
  const observer = new MutationObserver(callback);
  let active = false;
  return (enabled: boolean) => {
    if (active === enabled) return;
    active = enabled;
    if (enabled) observer.observe(document.body, { subtree: true, childList: true, attributeFilter });
    else observer.disconnect();
  };
}

// Position updates do not change the playlist row or its play/pause icon.
// A local replacement uses the native player UID, which can differ from
// the item the host reports for a sorted playlist.
export function watchPlaylistPlayback(
  host: Host,
  update: () => void,
  readUid: () => string | undefined,
  relevant?: (context: string | undefined) => boolean,
) {
  let lastContext: string | undefined;
  let lastUid: string | undefined;
  let wasPlaying: boolean | undefined;
  return host.watchControls(() => {
    const context = host.playbackContextUri() ?? undefined;
    if (relevant && !relevant(context)) {
      wasPlaying = undefined;
      return;
    }
    const uid = readUid() ?? undefined;
    const playing = host.playing();
    if (lastContext === context && lastUid === uid && wasPlaying === playing) return;
    lastContext = context;
    lastUid = uid;
    wasPlaying = playing;
    update();
  });
}
