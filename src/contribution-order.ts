import { catalogueId } from "./spotify-song";
import type { ReviewSubmission } from "./creator/review-api";

export const orders = {
  newest: "Newest approved", oldest: "Oldest approved", share: "Largest contribution",
  title: "Song title", artist: "Artist", plays: "Most Lyssna plays",
};

export type Contribution = {
  song_id: string; spotify_id?: string; title: string; artists: string[];
  share: number; original: boolean; plays: number; approved_at?: string;
};

export function submissionHistory(rows: Iterable<ReviewSubmission>) {
  const history = [];
  for (const row of rows) {
    if (!row.instrumental) history.push({ row, time: Date.parse(row.submitted_at) });
  }
  return history.sort((a, b) => b.time - a.time);
}

const byTitle = (a: Contribution, b: Contribution) =>
  a.title.localeCompare(b.title) || a.song_id.localeCompare(b.song_id);

// The caller owns the eligible list. Build costly keys once per row, and
// leave the shared API objects untouched when more than one playlist syncs.
function sortSongs(songs: Contribution[], order: keyof typeof orders) {
  if (songs.length < 2) return songs;
  switch (order) {
    case "title": return songs.sort(byTitle);
    case "share": return songs.sort((a, b) => b.share - a.share || byTitle(a, b));
    case "plays": return songs.sort((a, b) => b.plays - a.plays || byTitle(a, b));
    case "artist": return sortBy(songs, song => song.artists.join(", "), (a, b) => a.localeCompare(b));
    default: {
      const sign = order === "oldest" ? 1 : -1;
      return sortBy(songs, song => song.approved_at ? sign * Date.parse(song.approved_at) : undefined,
        (a, b) => a === undefined || b === undefined ? Number(a === undefined) - Number(b === undefined) : a - b);
    }
  }
}

function sortBy<T>(songs: Contribution[], key: (song: Contribution) => T, compare: (a: T, b: T) => number) {
  return songs.map(song => ({ song, key: key(song) }))
    .sort((a, b) => compare(a.key, b.key) || byTitle(a.song, b.song))
    .map(item => item.song);
}

export function playlistTracks(eligible: Contribution[], order: keyof typeof orders) {
  const tracks = new Set<string>();
  let missing = 0;
  for (const song of sortSongs(eligible, order)) {
    if (catalogueId.test(song.spotify_id ?? "")) tracks.add("spotify:track:" + song.spotify_id);
    else missing++;
  }
  return { tracks: [...tracks], wanted: tracks, missing };
}
