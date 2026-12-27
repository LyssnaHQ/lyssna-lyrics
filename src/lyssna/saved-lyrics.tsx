import { memo, useMemo } from "react";
import { Download, Music2, Play, Trash2 } from "lucide-react";
import { isSongUri } from "../spotify-song";
import type { TransferLyrics } from "./transfer-format";

type Actions = {
  busy: boolean;
  act: (action: () => Promise<void>) => void;
  remove: (uri: string) => Promise<void>;
  onPlay: (uri: string) => Promise<void>;
  onDownload: (item: TransferLyrics) => void;
};

const SavedRow = memo(function SavedRow({ item, busy, act, remove, onPlay, onDownload }: Actions & {
  item: TransferLyrics;
}) {
  const name = item.name || "Unknown song";
  return (
    <li>
      {item.image ? (
        <img src={item.image} alt="" loading="lazy" />
      ) : (
        <span className="load-ttml-art" aria-hidden="true">
          <Music2 size={18} />
        </span>
      )}
      <span className="load-ttml-song">
        <strong title={name}>{name}</strong>
        {item.artists && (
          <small title={item.artists}>{item.artists}</small>
        )}
      </span>
      <span className="load-ttml-row-actions">
        <button
          aria-label={`Play ${name}`}
          title="Play"
          disabled={busy || !isSongUri(item.uri)}
          onClick={() => act(() => onPlay(item.uri))}
        >
          <Play size={14} fill="currentColor" />
        </button>
        <button
          aria-label={`Download lyrics for ${name}`}
          title={`Download ${item.kind.toUpperCase()}`}
          onClick={() => onDownload(item)}
        >
          <Download size={14} />
        </button>
        <button
          aria-label={`Delete saved lyrics for ${name}`}
          title="Delete"
          disabled={busy}
          onClick={() => act(() => remove(item.uri))}
        >
          <Trash2 size={14} />
        </button>
      </span>
    </li>
  );
});

export const SavedLyrics = memo(function SavedLyrics({ saved, filter, ...actions }: Actions & {
  saved: TransferLyrics[] | null;
  filter: string;
}) {
  const query = filter.trim().toLocaleLowerCase();
  const searching = !!query;
  const labels = useMemo(() => searching
    ? saved?.map(item => `${item.name} ${item.artists}`.toLocaleLowerCase())
    : undefined, [saved, searching]);

  if (saved === null) return <p className="load-ttml-empty">Loading saved lyrics…</p>;
  if (!saved.length) return <p className="load-ttml-empty">No saved lyrics yet. Persistent loads appear here.</p>;
  const shown = labels ? saved.filter((_, i) => labels[i].includes(query)) : saved;
  if (!shown.length) return <p className="load-ttml-empty">No saved lyrics match.</p>;
  return <ul className="load-ttml-saved">
    {shown.map(item => <SavedRow key={item.uri} item={item} {...actions} />)}
  </ul>;
});
