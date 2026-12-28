import { ignoreFailure } from "../ignore-failure";
import { deleteIfCurrent, setBounded } from "../bounded-cache";
import type { Host, TtmlTrack } from "../host";
import { normalizeIsrc } from "../spotify-track-metadata";
import { artistLabel, catalogueId, catalogueTrack } from "../spotify-song";
import { getReview, reviewSubmission, type ReviewLink, type ReviewSubmission } from "./review-api";

interface ReviewSong {
  id: string;
  title: string;
  artists?: string[];
  cover_url?: string;
  links?: ReviewLink[];
  current_revision_id?: string;
}

// Desktop submissions can identify the recording solely by ISRC. Spotify
// search is ranked, so verify the recording code before using any result.
async function findRecording(host: Host, isrc: string) {
  const query = "isrc:" + isrc;
  const checked = new Set<string>();
  for (const search of [host.searchTrackSuggestions, host.searchTracks]) {
    const results = await search(query).catch(() => []);
    const matches = await Promise.all(results.map(async track => {
      const id = catalogueTrack.exec(track.uri)?.[1];
      if (!id || checked.has(id)) return;
      const code = await host.lookupIsrc(id, track.external_ids?.isrc).catch(ignoreFailure);
      if (code) checked.add(id);
      return code === isrc ? id : undefined;
    }));
    const ids = matches.filter((id): id is string => !!id);
    if (ids.length === 1) return ids[0];
    if (ids.length > 1) {
      const status = await Promise.all(ids.map(id => host.trackPlayability("spotify:track:" + id).catch(ignoreFailure)));
      return ids.find((_, i) => status[i]?.playable) ?? ids[0];
    }
  }
}

function spotifyLink(links?: ReviewLink[]) {
  return links?.find(link => link.platform === "spotify" && catalogueId.test(link.external_id))?.external_id;
}

async function reviewTrack(submission: ReviewTrackSource, host: Host) {
  const source = submission.id && !submission.proposed_links
    ? await reviewSubmission(submission.id).catch(() => submission) : submission;
  const songId = source.song_id ?? submission.song_id;
  const song = () => songId ? getReview<ReviewSong>(`/v1/songs/${encodeURIComponent(songId)}`).catch(ignoreFailure) : undefined;
  const proposed = spotifyLink(source.proposed_links);
  if (proposed) return { id: proposed, song };
  const linked = await song();
  const direct = spotifyLink(linked?.links);
  if (direct) return { id: direct, linked };
  const codes = new Set<string>();
  for (const link of [...(source.proposed_links ?? []), ...(linked?.links ?? [])]) {
    const code = link.platform === "isrc" && normalizeIsrc(link.external_id);
    if (code) codes.add(code);
  }
  for (const isrc of codes) {
    const id = await findRecording(host, isrc);
    if (id) return { id, linked, isrc };
  }
  return { linked, isrc: codes.values().next().value };
}

export type ReviewTrackSource = Partial<Pick<ReviewSubmission, "id" | "song_id" | "proposed_links">>;
export type ReviewTrack = { uri?: string; isrc?: string; cover?: string; artists?: string; artistLinks?: TtmlTrack["artists"] };
const reviewTracks = new Map<string, Promise<ReviewTrack>>();

export function reviewTrackInfo(submission: ReviewTrackSource, host: Host) {
  let key = `${submission.id ?? ""}:${submission.song_id ?? ""}`;
  for (const link of submission.proposed_links ?? []) {
    if (link.platform === "spotify" || link.platform === "isrc") key += "," + link.external_id;
  }
  const cached = reviewTracks.get(key);
  if (cached) return cached;
  const info = reviewTrack(submission, host).then(async ({ id, linked, song, isrc }): Promise<ReviewTrack> => {
    const artists = linked?.artists?.join(", ");
    const cover = linked?.cover_url?.startsWith("https://") ? linked.cover_url : undefined;
    if (!id) return { artists, cover, isrc };
    const uri = `spotify:track:${id}`;
    const playing = host.track();
    if (playing?.id === id && playing.cover) return {
      uri, isrc, cover: playing.cover, artists: playing.artists,
      artistLinks: playing.artistLinks?.length ? playing.artistLinks : [{ name: playing.artists, uri: playing.artistUri }],
    };
    if (cover && artists) return { uri, isrc, cover, artists };
    const track = await host.lookupTrack(id).catch(ignoreFailure);
    const image = track?.album?.images?.findLast(image => image.url)?.url;
    const fallback = image ? undefined : await song?.();
    const fallbackCover = fallback?.cover_url?.startsWith("https://") ? fallback.cover_url : undefined;
    return { uri, isrc, cover: image ?? cover ?? fallbackCover, artistLinks: track?.artists,
      artists: artistLabel(track?.artists) || artists || fallback?.artists?.join(", ") };
  });
  setBounded(reviewTracks, key, info, 128);
  void info.then(track => {
    if (!track.cover || !track.uri) deleteIfCurrent(reviewTracks, key, info);
  }, () => {
    deleteIfCurrent(reviewTracks, key, info);
  });
  return info;
}
