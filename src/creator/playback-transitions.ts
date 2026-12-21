import { checkLocalPlayback, useLocalDevice } from "../spotify-connect";
import { useEffect } from "react";
import type { Host } from "../host";

const names = ["audioCrossfade", "autoMix"] as const;
const recoveryKey = (name: typeof names[number]) => `lyssna-lyrics.creator-playback.${name}`;
let pending = Promise.resolve();
// Creator and Auto Record can both be using the same Spotify player.
const sessions = new WeakMap<Host, { users: number; changed: Set<typeof names[number]> }>();

function saved(key: string) {
  try { return sessionStorage.getItem(key) === "true"; } catch { return false; }
}

function remember(key: string, restore: boolean) {
  try {
    if (restore) sessionStorage.setItem(key, "true");
    else sessionStorage.removeItem(key);
  } catch { /* Normal close still restores the in-memory value. */ }
}

async function restoreTransition(control: NonNullable<ReturnType<Host["playbackTransition"]>>, key: string) {
  if (!await control.getValue()) {
    if (!await checkLocalPlayback()) return;
    await control.setValue(true);
  }
  remember(key, false);
}

export function useCreatorPlaybackTransitions(host: Host, enabled: boolean) {
  const here = useLocalDevice();
  useEffect(() => {
    if (!enabled || !here) return;
    const session = sessions.get(host) ?? { users: 0, changed: new Set<typeof names[number]>() };
    sessions.set(host, session);
    let closed = false;
    function apply(active: boolean) {
      pending = pending.then(async () => {
        for (const name of names) {
          if (active !== (session.users > 0)) return;
          const control = host.playbackTransition(name);
          if (!control) continue;
          const key = recoveryKey(name);
          try {
            if (active) {
              if (!await control.getValue() || !await checkLocalPlayback() || !session.users) continue;
              session.changed.add(name);
              remember(key, true);
              await control.setValue(false);
            } else if (session.changed.has(name) || saved(key)) {
              await restoreTransition(control, key);
              session.changed.delete(name);
            }
          } catch { /* Keep the recovery marker if Spotify could not restore the setting. */ }
        }
      });
    }
    if (++session.users === 1) apply(true);
    const restore = () => {
      if (closed) return;
      closed = true;
      if (--session.users === 0) apply(false);
    };
    window.addEventListener("pagehide", restore, { once: true });
    return () => {
      window.removeEventListener("pagehide", restore);
      restore();
    };
  }, [host, enabled, here]);
}

export function restoreCreatorPlaybackTransitions(host: Host) {
  pending = pending.then(async () => {
    if (sessions.get(host)?.users) return;
    for (const name of names) {
      const key = recoveryKey(name);
      if (!saved(key)) continue;
      const control = host.playbackTransition(name);
      if (!control) continue;
      try {
        await restoreTransition(control, key);
      } catch { /* Retry recovery on the next launch. */ }
    }
  });
}
