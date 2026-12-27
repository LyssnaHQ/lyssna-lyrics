import { ignoreFailure } from "./ignore-failure";
import { useEffect, useState } from "react";
import type { Host, Track } from "./host";
import { cachedLyssnaProfile, readLyssnaProfile, subscribeLyssnaAccount, type LyssnaProfile } from "./lyssna-account";
import { lyssnaInstallReady } from "./lyssna-api";
import { markLyssnaInstrumental } from "./lyssna-provider";

function canMarkInstrumental(profile?: LyssnaProfile) {
  return (profile?.tierLevel ?? 0) >= 3 ||
    ["uploader", "reviewer", "moderator", "admin"].includes(profile?.role ?? "");
}

export function InstrumentalAction({ track, host, notify }: {
  track: Track; host: Host; notify(message: string, error?: boolean): void;
}) {
  const [allowed, setAllowed] = useState(() => canMarkInstrumental(cachedLyssnaProfile()));
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  useEffect(() => {
    if (track.local) return;
    let active = true;
    const sync = () => {
      if (active) setAllowed(canMarkInstrumental(cachedLyssnaProfile()));
    };
    const update = () => {
      sync();
      if (!cachedLyssnaProfile()) void readLyssnaProfile().then(sync).catch(ignoreFailure);
    };
    const unsubscribe = subscribeLyssnaAccount(update);
    window.addEventListener(lyssnaInstallReady, update);
    update();
    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener(lyssnaInstallReady, update);
    };
  }, [track.local]);
  if (track.local || !allowed) return null;
  return <button type="button" disabled={busy || submitted} onClick={async () => {
    if (!canMarkInstrumental(cachedLyssnaProfile())) return;
    setBusy(true);
    try {
      notify(await markLyssnaInstrumental(track, host));
      setSubmitted(true);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Couldn’t update instrumental status.", true);
    } finally { setBusy(false); }
  }}>{busy ? "Saving…" : "Mark as instrumental"}</button>;
}
