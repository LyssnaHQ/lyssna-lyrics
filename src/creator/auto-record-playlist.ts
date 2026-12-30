import { isDJPlaylist, sortedPlaylistContext, type Host } from "../host";
import { playbackIsLocal } from "../spotify-connect";
import { cataloguePlaylist, isSongUri } from "../spotify-song";
import { logDiagnostic } from "../diagnostics";
import { recordedTracksByKey } from "./captured-replay";
import { readRecordedPlaylist } from "./playlist-library";
import { creatorOwnsRepeat } from "./repeat";
import { matchRecordingRows, recordingAliases, recordingKey } from "./recording-identity";

type Run = {
  uri: string;
  id: string;
  controller: AbortController;
  songs: Set<string>;
  missing: Set<string>;
  checking: boolean;
  savedDuringCheck: Set<string>;
  finished: boolean;
  previous?: "track" | "off";
};

export function autoRecordPlaylist(host: Host, sync: () => void) {
  let run: Run | undefined;
  let repeatChange = Promise.resolve();
  const current = (target: Run) => run === target && !creatorOwnsRepeat(host) &&
    host.playbackContextUri() === target.uri && playbackIsLocal();

  function restore(target: Run) {
    const previous = target.previous;
    if (!previous) return;
    target.previous = undefined;
    repeatChange = repeatChange.then(async () => { await host.setRepeat(previous, () => host.repeat() === "context"); })
      .catch(() => logDiagnostic?.("creator", "playlist-repeat-restore-failed"));
  }

  function stop() {
    if (!run) return;
    run.controller.abort();
    restore(run);
    run = undefined;
  }

  async function check(target: Run) {
    target.checking = true;
    target.savedDuringCheck.clear();
    try {
      const playlist = await readRecordedPlaylist(target.id, target.controller.signal);
      if (run !== target) return;
      const recordings = await recordedTracksByKey(true);
      if (run !== target) return;
      const complete = new Set<string>();
      for (const item of recordings.values()) {
        if (item.version === 4 && item.coverage.sealed) complete.add(item.key);
      }
      const songs = new Set<string>();
      const missing = new Set<string>();
      for (const { uri } of playlist.tracks) {
        if (!isSongUri(uri) || songs.has(uri)) continue;
        songs.add(uri);
        if (!complete.has(recordingKey(uri))) missing.add(uri);
      }
      target.songs = songs;
      target.missing = missing;
      // Metadata requests must not hold playback on an already saved song.
      void matchRecordingRows(playlist.tracks, target.controller.signal).then(() => {
        if (target !== run || target.finished) return;
        for (const uri of target.missing) if (complete.has(recordingKey(uri))) target.missing.delete(uri);
        sync();
      });
      if (!songs.size) {
        target.finished = true;
        restore(target);
      }
      else if (target.missing.size && !target.previous) {
        repeatChange = repeatChange.then(async () => {
          if (!current(target) || target.finished) return;
          const previous = host.repeat();
          if (previous === "context") return;
          target.previous = previous;
          await host.setRepeat("context", () => current(target) && !target.finished);
        }).catch(() => logDiagnostic?.("creator", "playlist-repeat-failed"));
        await repeatChange;
      }
      for (const uri of target.savedDuringCheck) target.missing.delete(uri);
    } catch {
      // Never pause on a partial playlist response.
      if (run === target) {
        target.finished = true;
        target.songs.clear();
        restore(target);
        logDiagnostic?.("creator", "recording-playlist-unavailable");
      }
    } finally {
      target.checking = false;
      if (run === target) sync();
    }
  }

  return {
    stop,
    sealed(uri: string) {
      if (!run || run.finished) return;
      const aliases = recordingAliases(recordingKey(uri));
      if (run.checking) {
        for (const alias of aliases) run.savedDuringCheck.add(alias);
        return;
      }
      const before = run.missing.size;
      for (const alias of aliases) run.missing.delete(alias);
      if (before === run.missing.size) return;
      // Re-read before pausing in case the playlist changed during recording.
      if (!run.missing.size) void check(run);
    },
    // Hold automatic advances while checking whether the playlist should stop.
    hold(song: string, repairing = false) {
      if (creatorOwnsRepeat(host)) return true;
      const uri = host.playbackContextUri();
      if (run && run.uri !== uri) stop();
      if (!uri) return false;
      if (!run) {
        // Read the source playlist, but keep the full trackset URI for session checks.
        const id = cataloguePlaylist.exec(uri)?.[1] ?? sortedPlaylistContext.exec(uri)?.[1];
        if (!id || isDJPlaylist("spotify:playlist:" + id) || !host.playing() || host.djNarrating()) return false;
        run = { uri, id, controller: new AbortController(), songs: new Set(), missing: new Set(),
          checking: false, savedDuringCheck: new Set(), finished: false };
        void check(run);
      }
      const target = run;
      // The current track can repair known gaps during a playlist read.
      if (target.checking) return !repairing;
      if (!target.songs.has(song) || target.missing.size) return false;
      if (!target.finished && host.playing() && !host.djNarrating()) {
        target.finished = true;
        void repeatChange.then(() => host.toggleIf(() => {
          const uri = host.trackUri();
          return current(target) && !!uri && target.songs.has(uri) &&
            host.playing() && !host.paused() && !host.djNarrating();
        }))
          .catch(() => logDiagnostic?.("creator", "recording-playlist-pause-failed"))
          .finally(() => restore(target));
      }
      return true;
    },
  };
}
