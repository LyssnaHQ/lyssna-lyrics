import { ignoreFailure } from "../ignore-failure";
import { deleteIfCurrent } from "../bounded-cache";
import { checkLocalPlayback, playbackIsLocal, useLocalDevice } from "../spotify-connect";
import { useEffect } from "react";
import type { Host } from "../host";
import { waitForPlayer } from "../playback";
import { spotifySongUri } from "../spotify-song";

const sessions = new WeakMap<Host, symbol>();
const pendingRestores = new WeakMap<Host, Promise<void>>();
type RepeatSession = { users: number; enable(): void; stop(): void };
const activeRepeat = new WeakMap<Host, RepeatSession>();

export function creatorOwnsRepeat(host: Host) {
  return activeRepeat.has(host) || pendingRestores.has(host);
}

const repeatRecoveryKey = "lyssna-lyrics.v1.creator-repeat";
type RepeatChange = { previous: "off" | "context"; token: string };

function savedRepeatChange(): string | null {
  try { return sessionStorage.getItem(repeatRecoveryKey); }
  catch { return null; }
}

function rememberRepeat(previous: RepeatChange["previous"]): RepeatChange {
  const token = `${previous}:${crypto.randomUUID()}`;
  // Save before asking Spotify to change modes so a reload can recover an interrupted request.
  try { sessionStorage.setItem(repeatRecoveryKey, token); }
  catch { /* The editor can still restore the mode when it closes normally. */ }
  return { previous, token };
}

async function restoreRepeat(host: Host, change: RepeatChange) {
  if (!await checkLocalPlayback()) return;
  const saved = savedRepeatChange();
  if (saved && saved !== change.token) return;
  if (host.repeat() === "track") {
    await host.setRepeat(change.previous);
    await waitForPlayer(host, () => host.repeat() !== "track", 700);
  }
  if (host.repeat() !== "track" && savedRepeatChange() === change.token) {
    try { sessionStorage.removeItem(repeatRecoveryKey); }
    catch { /* A later startup can discard the completed recovery. */ }
  }
}

export function startCreatorRepeatRecovery(host: Host) {
  const token = savedRepeatChange();
  const previous = token?.split(":")[0];
  if (!token || (previous !== "off" && previous !== "context")) return () => {};
  let stopped = false;
  let markReady: () => void;
  const ready = new Promise<void>((resolve) => { markReady = resolve; });
  const restored = ready.then(async () => {
    if (stopped || savedRepeatChange() !== token) return;
    // Spotify can publish the saved repeat mode shortly after it restores the track.
    await waitForPlayer(host, () => host.repeat() === "track", 700);
    if (!stopped && savedRepeatChange() === token) await restoreRepeat(host, { previous, token });
  }).catch(() => {
    // Preserve the saved mode if Spotify rejects the recovery.
  }).finally(() => {
    deleteIfCurrent(pendingRestores, host, restored);
  });
  pendingRestores.set(host, restored);

  let unwatch: (() => void) | undefined;
  function stopWatching() {
    unwatch?.();
    unwatch = undefined;
  }
  function onState() {
    if (!playbackIsLocal() || !host.trackId() || host.djNarrating()) return;
    stopWatching();
    markReady();
  }
  unwatch = host.watchControls(onState);
  onState();
  return () => {
    stopped = true;
    stopWatching();
    markReady();
  };
}

export function useCreatorRepeat(host: Host, notify: (message: string, error?: boolean) => void, enabled: boolean, reviewTrack?: string) {
  const here = useLocalDevice();
  const activeHere = enabled && here;
  useEffect(() => {
    if (!activeHere) return;
    const release = (active: RepeatSession) => () => {
      if (--active.users > 0) return;
      activeRepeat.delete(host);
      active.stop();
    };
    const existing = activeRepeat.get(host);
    if (existing) {
      existing.users++;
      return release(existing);
    }
    const session = Symbol();
    const previousRestore = pendingRestores.get(host);
    const ownsSession = () => sessions.get(host) === session;
    let open = true;
    let prepared: Promise<void> | undefined;
    let stopWaiting: (() => void) | undefined;
    let repeatChange: RepeatChange | undefined;
    let restoreContext: (() => Promise<void>) | undefined;

    async function prepare(trackId: string, previousRepeat: ReturnType<Host["repeat"]>) {
      if (previousRepeat === "track" || !await checkLocalPlayback() || !open || host.trackId() !== trackId) return;
      const restoreMode = previousRepeat;
      const originalPlayback = host.playbackId();
      const originalContext = host.playbackContextUri();
      const sameTrack = () => playbackIsLocal() && host.trackId() === trackId && !host.djNarrating();
      const changedTrack = () => {
        const current = host.trackId();
        return current !== undefined && current !== trackId;
      };
      const original = () => sameTrack() && (!originalPlayback || host.playbackId() === originalPlayback) &&
        (!originalContext || host.playbackContextUri() === originalContext);
      async function requestRepeat() {
        repeatChange ??= rememberRepeat(restoreMode);
        try { await host.setRepeat("track"); } catch { /* A blocked context can reject the command. */ }
      }

      if (!host.repeatTrackBlocked()) {
        await requestRepeat();
        await waitForPlayer(host, () => host.repeat() === "track" || !original(), 700);
      }
      if (!open || !ownsSession() || !original() || host.repeat() === "track") return;

      const uri = spotifySongUri(trackId);
      const previousContext = host.creatorPlaybackContext(uri);
      const previousPosition = host.position();
      const wasPlaying = host.playing();
      const wasBlocked = host.repeatTrackBlocked();
      await host.playTrack(uri);
      const restarted = () => sameTrack() && (
        (!!host.playbackId() && host.playbackId() !== originalPlayback) ||
        (!!host.playbackContextUri() && host.playbackContextUri() !== originalContext) ||
        (wasBlocked && !host.repeatTrackBlocked()) || (!originalPlayback && !originalContext && !wasBlocked)
      );
      await waitForPlayer(host, () => restarted() || changedTrack(), 2_000);
      if (!sameTrack() || !ownsSession()) return;
      if (!restarted()) throw new Error("Spotify couldn’t restart this track for Repeat One.");

      const duration = host.duration();
      const end = duration > 0 ? Math.max(0, duration - 1) : Infinity;
      host.seek(Math.round(Math.max(0, Math.min(previousPosition, end))));

      const restartedPlayback = host.playbackId();
      const restartedContext = host.playbackContextUri();
      if (previousContext && (restartedPlayback || restartedContext)) restoreContext = async () => {
        if (sameTrack() && host.playbackId() === restartedPlayback && host.playbackContextUri() === restartedContext) {
          await host.restoreCreatorPlaybackContext(previousContext, host.position(), host.playing());
        }
      };
      if (!wasPlaying && host.playing()) host.toggle();
      if (!open) return;
      await requestRepeat();
      await waitForPlayer(host, () => host.repeat() === "track" || !sameTrack(), 700);
      if (open && ownsSession() && sameTrack() && host.repeat() !== "track") notify("Spotify couldn’t enable Repeat One for this track.", true);
    }

    function enable() {
      const trackId = host.trackId();
      if (!open || !ownsSession() || !trackId || host.djNarrating()) return;
      prepared = Promise.resolve(prepared).then(() => {
        if (open && ownsSession() && host.trackId() === trackId) return prepare(trackId, host.repeat());
      }).catch(() => {
        if (open && ownsSession() && host.trackId() === trackId) notify("Spotify couldn’t restart this track for Repeat One.", true);
      });
    }
    function start() {
      if (prepared) return;
      enable();
      if (prepared) stopWaiting?.();
    }
    function begin() {
      if (!open) return;
      sessions.set(host, session);
      start();
      if (!prepared) stopWaiting = host.watchControls(start);
      if (prepared) stopWaiting?.();
    }
    // A fast return to Creator must read the original repeat mode after it is restored.
    if (previousRestore) void previousRestore.then(begin);
    else begin();
    const stop = () => {
      open = false;
      stopWaiting?.();
      const restored = Promise.resolve(previousRestore).then(() => prepared).then(async () => {
        if (!ownsSession()) return;
        try { if (repeatChange) await restoreRepeat(host, repeatChange); } catch { /* Spotify can reject the old mode. */ }
        if (ownsSession()) await restoreContext?.();
      }).catch(ignoreFailure).finally(() => {
        if (ownsSession()) sessions.delete(host);
        deleteIfCurrent(pendingRestores, host, restored);
      });
      pendingRestores.set(host, restored);
    };
    const active = { users: 1, enable, stop };
    activeRepeat.set(host, active);
    return release(active);
  }, [host, notify, activeHere]);
  useEffect(() => {
    if (activeHere && reviewTrack) activeRepeat.get(host)?.enable();
  }, [activeHere, host, reviewTrack]);
}
