import { memo } from "react";
import { ChevronDown, Trash2, X } from "lucide-react";
import { dismissOnBackdrop } from "../backdrop";
import { stopPropagation } from "../listen";
import { artistLabel } from "../spotify-song";
import { IS_MAC } from "./environment";
import { type DraftVersion, type SavedSong, savedLabel } from "./ttml-saves";
import type { Track } from "./types";

export interface SaveList {
  songs: SavedSong[];
  versions: DraftVersion[];
}

interface Props {
  saves: SaveList;
  track?: Track;
  today: number;
  textLocked: boolean;
  olderSaves: boolean;
  setOlderSaves: (show: boolean) => void;
  setTrack: (track: Track) => void;
  setSaves: (saves: SaveList | null) => void;
  restore: (version: DraftVersion) => void;
  forget: (song: SavedSong) => void;
}

export const SavesDialog = memo(function SavesDialog({
  saves, track, today, textLocked, olderSaves, setOlderSaves, setTrack, setSaves, restore, forget,
}: Props) {
  const close = () => setSaves(null);
  return (
    <div className="ttml-dialog-backdrop" {...dismissOnBackdrop(close)}>
      <div
        className="ttml-dialog ttml-saves"
        role="dialog"
        aria-label="TTML saves"
        onClick={stopPropagation}
      >
        <header>
          <h3>Saves</h3>
          <button onClick={close} aria-label="Close saves">
            <X size={16} />
          </button>
        </header>
        <p className="ttml-hint">
          Drafts save automatically. A dated version is kept every 10 minutes,
          whenever you leave a song and when you press {IS_MAC ? "Cmd" : "Ctrl"}
          +S, up to 10 per song.
        </p>
        {track && (
          <section>
            <h4>Versions of {track.name}</h4>
            {saves.versions.length ? (
              <ul>
                {(olderSaves ? saves.versions : saves.versions.slice(0, 2)).map((version) => (
                  <li key={version.id ?? version.savedAt}>
                    <span>
                      <strong>{savedLabel(version.savedAt, today)}</strong>
                      <small>
                        {version.lines.length} line
                        {version.lines.length === 1 ? "" : "s"}
                      </small>
                    </span>
                    <button disabled={textLocked} onClick={() => restore(version)}>Restore</button>
                  </li>
                ))}
                {saves.versions.length > 2 && (
                  <li className="ttml-saves-more">
                    <button
                      aria-expanded={olderSaves}
                      onClick={() => setOlderSaves(!olderSaves)}
                    >
                      {olderSaves
                        ? "Hide older versions"
                        : `${saves.versions.length - 2} older version${saves.versions.length === 3 ? "" : "s"}`}
                      <ChevronDown
                        size={15}
                        className={olderSaves ? "open" : ""}
                      />
                    </button>
                  </li>
                )}
              </ul>
            ) : (
              <p className="ttml-hint">No earlier versions yet.</p>
            )}
          </section>
        )}
        <section>
          <h4>Saved songs</h4>
          {saves.songs.length ? (
            <ul>
              {saves.songs.map((saved) => (
                <li
                  key={saved.uri}
                  className={saved.uri === track?.uri ? "current" : ""}
                >
                  <span>
                    <strong>{saved.song?.name ?? saved.uri}</strong>
                    <small>
                      {saved.song &&
                        `${artistLabel(saved.song.artists)} · `}
                      {saved.savedAt
                        ? `Saved ${savedLabel(saved.savedAt, today)}`
                        : "Saved before save times were kept"}
                    </small>
                  </span>
                  {saved.uri !== track?.uri && (
                    <button
                      disabled={!saved.song}
                      title={
                        saved.song
                          ? undefined
                          : "Play this song to open its draft"
                      }
                      onClick={() => {
                        if (saved.song) setTrack(saved.song);
                        close();
                      }}
                    >
                      Open
                    </button>
                  )}
                  <button
                    className="danger"
                    onClick={() => forget(saved)}
                    aria-label={`Delete saves for ${saved.song?.name ?? saved.uri}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="ttml-hint">Nothing saved yet.</p>
          )}
        </section>
      </div>
    </div>
  );
});
