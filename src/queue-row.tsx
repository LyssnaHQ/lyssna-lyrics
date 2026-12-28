import { Fragment, memo, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Play } from "lucide-react";
import { ignoreFailure } from "./ignore-failure";
import { dateAndTime } from "./local-date";
import { preventDefault } from "./listen";
import { cataloguePath, type Host, type TtmlTrack } from "./host";
import { reviewTrackInfo } from "./creator/review-track";
import { catalogueId } from "./spotify-song";
import { TrackArtwork } from "./spotify-artwork";
import { CatalogueLink } from "./track-metadata";
import { useReviewTrack } from "./creator/use-review-track";

export type Claim = { id: string; title: string; user: { id: string; username: string }; expires_at: string };
export type WantedItem = {
  key: string; cover_url?: string; title: string; artists: string[]; spotify_id?: string; requests: number; listeners: number;
  claim?: Claim; submission?: { id: string; status: string }; reserved?: { reason: string }; high_quality: boolean;
};
export type PendingSubmission = Pick<WantedItem, "title" | "artists" | "spotify_id" | "cover_url"> & {
  id: string; song_id: string; submitted_at: string;
};

function artistPath(links: TtmlTrack["artists"] | undefined, name: string, index: number) {
  if (!links?.length) return;
  const normalized = name.trim().toLowerCase();
  const matches = (artist: TtmlTrack["artists"][number]) => artist.name.trim().toLowerCase() === normalized;
  const artist = links[index] && matches(links[index]) ? links[index] : links.find(matches);
  return cataloguePath(artist?.uri ?? (artist?.id && "spotify:artist:" + artist.id));
}

type QueueEntry = {
  host: Host;
  item: WantedItem | PendingSubmission;
  position?: number | "blocked";
};

export function QueueRow({ host, item, children, position, onPlay }: QueueEntry & {
  children?: ReactNode; onPlay(uri: string): void;
}) {
  const row = useRef<HTMLLIElement>(null);
  const id = catalogueId.test(item.spotify_id ?? "") ? item.spotify_id : undefined;
  const uri = id && "spotify:track:" + id;
  return <li ref={row} className="whats-new-release wanted-row">
    <QueueTrack host={host} item={item} position={position} row={row} id={id} uri={uri} />
    <div className="wanted-actions">
      {children}
      {uri && <button type="button" className="review-icon" title="Play" aria-label={`Play ${item.title}`}
        onClick={() => onPlay(uri)}><Play size={16} fill="currentColor" /></button>}
    </div>
  </li>;
}

// Clipboard actions change as the user types, plays or claims a song.
// Keep the artwork observer and catalogue links independent of those actions.
const QueueTrack = memo(function QueueTrack({ host, item, position, row, id, uri }: QueueEntry & {
  row: RefObject<HTMLLIElement | null>; id?: string; uri?: string;
}) {
  const cover = item.cover_url?.startsWith("https://") ? item.cover_url : undefined;
  const [failed, setFailed] = useState<string>();
  const source = useMemo(() => id
    ? { proposed_links: [{ platform: "spotify", external_id: id }] } : undefined, [id]);
  const fallback = useReviewTrack(host, !cover || failed === cover ? source : undefined, row);
  const artwork = <TrackArtwork src={cover === failed ? fallback?.cover : cover} loading="lazy"
    onUnavailable={() => setFailed(cover)} />;
  const artists = item.artists?.length ? item.artists : fallback?.artistLinks?.map(artist => artist.name);
  const pending = "submitted_at" in item;
  const submitted = pending ? Date.parse(item.submitted_at) : NaN;
  const status = pending ? "" : [
    item.reserved && `Reserved. ${item.reserved.reason}`,
    item.submission && (item.submission.status === "pending" ? "In review" : "Changes requested"),
    item.claim && `Claimed by @${item.claim.user.username} until ${new Date(item.claim.expires_at).toLocaleString()}`,
  ].filter(Boolean).join(" · ");
  return <>
    {id ? <button type="button" className="whats-new-cover" aria-label={`Open ${item.title}`}
      onClick={() => host.navigate("/track/" + id)}>{artwork}</button>
      : <div className="whats-new-cover">{artwork}</div>}
    <div className="whats-new-release-text">
      {uri ? <CatalogueLink host={host} uri={uri} className="whats-new-title">{item.title}</CatalogueLink>
        : <span className="whats-new-title">{item.title}</span>}
      {!!artists?.length && <span title={artists.join(", ")}>{artists.map((name, index) => {
        const path = artistPath(fallback?.artistLinks, name, index);
        const href = path ?? "/search/" + encodeURIComponent(name) + "/artists";
        return <Fragment key={index}>{index > 0 && ", "}
          <a href={href} onClick={async event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            preventDefault(event);
            const track = !path && source && !fallback ? await reviewTrackInfo(source, host).catch(ignoreFailure) : fallback;
            if (row.current) host.navigate(path ?? artistPath(track?.artistLinks, name, index) ?? href);
          }}>{name}</a>
        </Fragment>;
      })}</span>}
      {position && <strong className="pending-position">
        {position === "blocked" ? "Waiting on your changes" : `Estimated #${position} in queue`}
      </strong>}
      {pending ? Number.isFinite(submitted) && <small>
        Submitted <time dateTime={item.submitted_at}>{dateAndTime(submitted)}</time>
      </small> : <small>{item.requests > 0 && `${item.requests} request${item.requests === 1 ? "" : "s"} · `}
        {item.listeners} listener{item.listeners === 1 ? "" : "s"}</small>}
      {status && <small className="wanted-status">{status}</small>}
    </div>
  </>;
});
