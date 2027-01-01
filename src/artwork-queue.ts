import type { Host } from "./host";
import { listen, onVisibilityChange } from "./listen";
import { motionPreference } from "./motion-preference";
import { playbackState } from "./playback-state";

/** Check at scheduling time and again before doing speculative artwork work. */
export function watchArtworkQueue(host: Host, view: Window, sync: () => void) {
  const motion = motionPreference(view);
  const connection = (view.navigator as Navigator & { connection?: Partial<EventTarget> & { saveData?: boolean } }).connection;
  const detach = [
    playbackState(host).subscribe(sync),
    onVisibilityChange(sync, view.document),
    listen(view, "online", sync),
    listen(view, "offline", sync),
    listen(motion, "change", sync),
  ];
  connection?.addEventListener?.("change", sync);
  return {
    allowed: () => !view.document.hidden && view.navigator.onLine && !connection?.saveData &&
      !motion.matches && host.repeat() !== "track",
    stop() {
      for (const remove of detach) remove();
      connection?.removeEventListener?.("change", sync);
    },
  };
}
