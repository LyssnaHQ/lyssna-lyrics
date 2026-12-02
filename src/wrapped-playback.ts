import type { Host } from "./host";
import { waitForPlayer } from "./playback";
import { spotifySongKey } from "./spotify-song";
import type { WrappedSong } from "./wrapped-data";

export function createWrappedPlayback(host: Host) {
  let pending = Promise.resolve();
  let generation = 0;
  let soundtrack: string | undefined;

  function stop() {
    soundtrack = undefined;
    ++generation;
  }

  function play(uri: string, startMs?: number, manual = false) {
    const current = ++generation;
    const isCurrentTrack = () => host.track()?.id === spotifySongKey(uri);
    pending = pending.then(async () => {
      if (current !== generation) return;
      if (!manual && isCurrentTrack()) {
        if (startMs !== undefined) await host.seek(startMs);
        if (current === generation && !host.playing()) await host.toggle();
        return;
      }
      if (startMs !== undefined && await host.playTrackAt(uri, startMs)) return;
      if (current !== generation) return;
      await host.playTrack(uri);
      if (startMs !== undefined &&
          await waitForPlayer(host, () => current !== generation || isCurrentTrack(), 2500) &&
          current === generation && isCurrentTrack()) {
        await host.seek(startMs);
      }
    }).catch(() => {
      if (current === generation) host.notifyError("Spotify couldn’t play the Wrapped track.");
    });
  }

  return {
    follow(song: WrappedSong) {
      const key = `${song.uri}/${song.startMs ?? ""}`;
      if (key === soundtrack) return;
      soundtrack = key;
      play(song.uri, song.startMs);
    },
    playTrack(uri: string) { play(uri, undefined, true); },
    stop,
  };
}
