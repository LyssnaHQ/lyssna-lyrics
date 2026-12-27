import { useMemo, useRef } from "react";
import type { Host } from "../host";
import { within } from "../request-timeout";
import { normalizeIsrc } from "../spotify-track-metadata";
import type { DraftAssist } from "./assist";
import { geniusMatch, type GeniusLink } from "./genius-match";
import type { Track } from "./types";

type Match = ReturnType<typeof geniusMatch>;
export type GeniusEditor = GeniusLink & { uri: string; match: Match };
type Recording = {
  uri: string;
  code?: string;
  match: Promise<Match>;
  lyrics?: Promise<{ found: string; page?: DraftAssist["genius"] }>;
};

export function useGeniusRequests(host: Host, playingUri?: string, localIsrc?: string) {
  const last = useRef<Recording>(undefined);

  return useMemo(() => {
    function recording(song: Track): Recording {
      const current = last.current;
      const code = normalizeIsrc(song.spotify?.isrc)
        ?? (song.is_local && song.uri === playingUri ? normalizeIsrc(localIsrc) : undefined);
      if (current?.uri === song.uri && current.code === code) return current;
      const match = (async () => {
        const isrc = code ?? (song.is_local ? undefined : await within(host.lookupIsrc(song.id), 4500));
        return geniusMatch(song, isrc);
      })();
      last.current = { uri: song.uri, code, match };
      return last.current;
    }

    // Share only pending lyrics. A later import should see corrections made elsewhere.
    function fetchGenius(song: Track) {
      const entry = recording(song);
      if (entry.lyrics) return entry.lyrics;
      const request = entry.match.then(match => match.lookup("lyrics"))
        .then(answer => ({ found: answer.text!, page: answer.song }))
        .finally(() => {
          if (entry.lyrics === request) entry.lyrics = undefined;
        });
      entry.lyrics = request;
      return request;
    }

    function clearLyrics() {
      if (last.current) last.current.lyrics = undefined;
    }

    return { matchFor: (song: Track) => recording(song).match, fetchGenius, clearLyrics };
  }, [host, playingUri, localIsrc]);
}
