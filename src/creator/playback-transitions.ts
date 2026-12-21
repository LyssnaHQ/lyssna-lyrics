import { checkLocalPlayback, useLocalDevice } from "../spotify-connect";
import { useEffect } from "react";
import type { Host } from "../host";

const names = ["audioCrossfade", "autoMix"] as const;
type Transition = typeof names[number];
const recoveryKey = (name: Transition) => `lyssna-lyrics.creator-playback.${name}`;
let pending = Promise.resolve();
// Creator keeps crossfade off through preview. Auto Record can hold either
// setting independently, so restore each only when its last user leaves.
type Session = { users: number; changed: boolean };
const sessions = {
  audioCrossfade: new WeakMap<Host, Session>(),
  autoMix: new WeakMap<Host, Session>(),
};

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

export function useCreatorPlaybackTransitions(host: Host, enabled: Record<Transition, boolean>) {
  const here = useLocalDevice();
  useTransitionSetting(host, "audioCrossfade", here && enabled.audioCrossfade);
  useTransitionSetting(host, "autoMix", here && enabled.autoMix);
}

function useTransitionSetting(host: Host, name: Transition, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const session = sessions[name].get(host) ?? { users: 0, changed: false };
    sessions[name].set(host, session);
    let closed = false;
    function apply(active: boolean) {
      pending = pending.then(async () => {
        if (active !== (session.users > 0)) return;
        try {
          const control = host.playbackTransition(name);
          if (!control) return;
          const key = recoveryKey(name);
          if (active) {
            if (!await control.getValue() || !await checkLocalPlayback() || !session.users) return;
            session.changed = true;
            remember(key, true);
            await control.setValue(false);
          } else if (session.changed || saved(key)) {
            await restoreTransition(control, key);
            session.changed = false;
          }
        } catch { /* Keep the recovery marker if Spotify could not restore the setting. */ }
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
  }, [host, name, enabled]);
}

export function restoreCreatorPlaybackTransitions(host: Host) {
  pending = pending.then(async () => {
    for (const name of names) {
      if (sessions[name].get(host)?.users) continue;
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
